import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getExerciseById, MUSCLES } from '../src/data/catalog';
import {
  applyJointPoseToSkeleton,
  createNeutralJointPose,
  createVirtualSkeleton,
} from '../src/engine/ikController';
import { syncAnatomyMaterials } from '../src/engine/materialController';
import { indexAndValidateScene } from '../src/engine/meshValidator';
import {
  attachMuscleBellyAttribute,
  computeMuscleBulgeMeters,
  dualQuaternionSkinPoint,
  ensureOutwardNormals,
  installBulgeShaderOnMaterial,
  matrixToDualQuaternion,
  MAX_BULGE_METERS,
  MIN_BULGE_METERS,
  patchMuscleVertexShaderWithDQS,
  resolveMuscleLineOfPull,
  smoothMuscleSkinWeights,
  type BulgeUniformHandle,
} from '../src/engine/muscleDeformer';

describe('Iteration 3.5A: Volume-Preserving Muscle Bulge & Line of Pull', () => {
  it('repairs inverted normals & winding from negative-scale FBX mirrors so left/right sides bulge symmetrically', () => {
    const geom = new THREE.SphereGeometry(0.06, 12, 10);
    // Simulate negative-scale FBX mirror that inverted normals inward
    const nrm = geom.getAttribute('normal');
    for (let i = 0; i < nrm.count; i++) {
      nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
    }
    const mesh = new THREE.Mesh(geom);
    expect(ensureOutwardNormals(mesh)).toBe(true);
    // Second pass should detect normals are now strictly outward
    expect(ensureOutwardNormals(mesh)).toBe(false);
  });

  it('computes smooth sin^1.5 aBellyWeight with 0 at tendon ends and ~1 at mid-belly', () => {
    const geom = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 12, 10);
    const mesh = new THREE.Mesh(geom);
    const attr = attachMuscleBellyAttribute(mesh, 'biceps_brachii', 'l');
    expect(attr).not.toBeNull();
    expect(attr!.count).toBe(geom.getAttribute('position').count);

    let minW = Infinity;
    let maxW = -Infinity;
    for (let i = 0; i < attr!.count; i++) {
      const w = attr!.getX(i);
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
    }
    expect(minW).toBeCloseTo(0, 3);
    expect(maxW).toBeGreaterThan(0.95);
    expect(maxW).toBeLessThanOrEqual(1.0001);
  });

  it('produces strictly continuous (zero jump) bulge progression across a full 0..1 rep cycle', () => {
    const samples: number[] = [];
    const steps = 100;
    for (let i = 0; i <= steps; i++) {
      const phase = i / steps;
      const effortFactor = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
      const strain = -0.22 * effortFactor;
      samples.push(
        computeMuscleBulgeMeters({
          muscleId: 'biceps_brachii',
          strain,
          activationWeight: 55,
          role: 'primary',
          effortFactor,
          bulgeIntensity: 1.0,
        }),
      );
    }

    // Must peak at phase 0.5 and have NO sudden jump anywhere (including across phase 0.5 & wraparound)
    expect(samples[50]!).toBeGreaterThan(samples[0]!);
    expect(samples[50]!).toBeLessThanOrEqual(MAX_BULGE_METERS);
    for (let i = 1; i <= steps; i++) {
      const delta = Math.abs(samples[i]! - samples[i - 1]!);
      expect(delta, `Sudden jump at step ${i}`).toBeLessThan(0.0006);
    }
  });

  it('bulges active shortening agonists positively and thins passively stretched antagonists within safe bounds', () => {
    const bicepsPeak = computeMuscleBulgeMeters({
      muscleId: 'biceps_brachii',
      strain: -0.22,
      activationWeight: 55,
      role: 'primary',
      effortFactor: 1.0,
      bulgeIntensity: 1.0,
    });
    expect(bicepsPeak).toBeGreaterThan(0.006);
    expect(bicepsPeak).toBeLessThanOrEqual(MAX_BULGE_METERS);

    const tricepsStretched = computeMuscleBulgeMeters({
      muscleId: 'triceps_brachii',
      strain: 0.24,
      activationWeight: 0,
      role: null,
      effortFactor: 1.0,
      bulgeIntensity: 1.0,
    });
    expect(tricepsStretched).toBeLessThan(-0.003);
    expect(tricepsStretched).toBeGreaterThanOrEqual(MIN_BULGE_METERS);

    const disabled = computeMuscleBulgeMeters({
      muscleId: 'biceps_brachii',
      strain: -0.25,
      activationWeight: 60,
      role: 'primary',
      effortFactor: 1.0,
      bulgeIntensity: 0,
    });
    expect(disabled).toBe(0);

    const latPeak = computeMuscleBulgeMeters({
      muscleId: 'latissimus_dorsi',
      strain: -0.15,
      activationWeight: 45,
      role: 'primary',
      effortFactor: 1.0,
      bulgeIntensity: 1.0,
    });
    expect(latPeak).toBeGreaterThan(0);
    expect(latPeak).toBeLessThan(bicepsPeak);
  });

  it('installs GPU DQS + bind-pose bulge shader on indexed muscle meshes and updates bulge uniform via syncAnatomyMaterials', () => {
    const root = new THREE.Group();
    const biceps = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 8, 6));
    biceps.name = 'biceps_brachii_l';
    const triceps = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 8, 6));
    triceps.name = 'triceps_brachii_l';
    root.add(biceps, triceps);

    const indexed = indexAndValidateScene(
      root,
      MUSCLES.map((m) => m.id),
      { warn: () => {} },
    );

    expect(biceps.geometry.getAttribute('aBellyWeight')).toBeDefined();
    const bMat = biceps.material as THREE.MeshStandardMaterial;
    const tMat = triceps.material as THREE.MeshStandardMaterial;
    expect(bMat.userData.bulgeUniform).toBeDefined();
    expect(installBulgeShaderOnMaterial(bMat)).toBe(bMat.userData.bulgeUniform);

    // Verify patched vertex shader replaces LBS with pure DQS and uses bind-pose `normal`
    const patched = patchMuscleVertexShaderWithDQS(THREE.ShaderLib.standard.vertexShader);
    expect(patched).toContain('void mat4ToDQ(');
    expect(patched).toContain('vec3 dqTransformPoint(');
    expect(patched).toContain('dqRotate( dqsQr, bindNorm )');
    expect(patched).toContain('transformed += restBulgeNormal * ( uBulge * aBellyWeight )');
    expect(patched).not.toContain('#include <skinning_vertex>');
    expect(patched).not.toContain('#include <skinnormal_vertex>');

    const curl = getExerciseById('dumbbell_bicep_curl');
    syncAnatomyMaterials(indexed, {
      exercise: curl,
      contractionType: 'concentric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: true,
      hideInactiveMuscles: false,
      peelSuperficial: false,
      inactiveOpacity: 0.18,
      pulseFactor: 0.9,
      effortFactor: 1.0,
      bulgeIntensity: 1.0,
      liveStretches: [
        {
          muscleId: 'biceps_brachii',
          strain: -0.2,
          status: 'shortened',
          currentLength: 0.28,
          restLength: 0.35,
        },
        {
          muscleId: 'triceps_brachii',
          strain: 0.18,
          status: 'stretched',
          currentLength: 0.38,
          restLength: 0.32,
        },
      ],
    });

    const bBulge = (bMat.userData.bulgeUniform as BulgeUniformHandle).value;
    const tBulge = (tMat.userData.bulgeUniform as BulgeUniformHandle).value;
    expect(bBulge).toBeGreaterThan(0.006);
    expect(tBulge).toBeLessThan(-0.002);
  });

  it('DQS matches rigid bone transforms across all 4 Shepperd branches and preserves 100% joint radius at 120° bend (eliminating LBS 50% volume collapse)', () => {
    const testRotations: THREE.Euler[] = [
      new THREE.Euler(0, 0, 0),
      new THREE.Euler(Math.PI, 0, 0), // 180° X branch
      new THREE.Euler(0, Math.PI, 0), // 180° Y branch
      new THREE.Euler(0, 0, Math.PI), // 180° Z branch
      new THREE.Euler(1.1, -0.8, 2.2), // compound rotation
    ];
    const p = new THREE.Vector3(0.18, 1.42, -0.05);

    for (const euler of testRotations) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(0.35, -0.22, 0.17),
        new THREE.Quaternion().setFromEuler(euler),
        new THREE.Vector3(1, 1, 1),
      );
      const dq = matrixToDualQuaternion(m);
      const qrLen = Math.hypot(...dq.qr);
      expect(qrLen).toBeCloseTo(1.0, 5);

      const expected = p.clone().applyMatrix4(m);
      const actual = dualQuaternionSkinPoint(p, [m], [1.0]);
      expect(actual.distanceTo(expected)).toBeLessThan(1e-5);
    }

    // 120° shoulder abduction joint-bend benchmark:
    // Pivot at (0, 1.4, 0), vertex 0.08m radially outward from joint pivot, 50/50 bone weights.
    const pivot = new THREE.Vector3(0, 1.4, 0);
    const radius = 0.08;
    const jointSurfaceVertex = new THREE.Vector3(0, 1.4 + radius, 0);

    const parentMat = new THREE.Matrix4(); // identity (torso)
    const childMat = new THREE.Matrix4()
      .makeTranslation(pivot.x, pivot.y, pivot.z)
      .multiply(new THREE.Matrix4().makeRotationZ((120 * Math.PI) / 180))
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));

    // Classic LBS collapses radius to cos(60°) = 50% (inward V-dent!)
    const lbsPos = jointSurfaceVertex
      .clone()
      .applyMatrix4(parentMat)
      .multiplyScalar(0.5)
      .add(jointSurfaceVertex.clone().applyMatrix4(childMat).multiplyScalar(0.5));
    expect(lbsPos.distanceTo(pivot)).toBeCloseTo(radius * 0.5, 4);

    // Dual Quaternion Skinning preserves 100.0% exact arc radius around the joint pivot!
    const dqsPos = dualQuaternionSkinPoint(jointSurfaceVertex, [parentMat, childMat], [0.5, 0.5]);
    expect(dqsPos.distanceTo(pivot)).toBeCloseTo(radius, 4);
  });

  it('smooths abrupt cross-joint skinning weight cliffs while keeping origin/insertion locked to bone', () => {
    const spineBone = new THREE.Bone();
    spineBone.name = 'Spine';
    const armBone = new THREE.Bone();
    armBone.name = 'LeftArm';
    const skeleton = new THREE.Skeleton([spineBone, armBone]);
    const geom = new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6, 10);
    const n = geom.getAttribute('position').count;
    const spineIdx = skeleton.bones.findIndex((b) => b.name === 'Spine');
    const armIdx = skeleton.bones.findIndex((b) => b.name === 'LeftArm');
    const skinIndices = new Uint16Array(n * 4);
    const skinWeights = new Float32Array(n * 4);
    const fiberU = new Float32Array(n);

    // Create an abrupt step cliff right at u = 0.5
    for (let i = 0; i < n; i++) {
      const y = geom.getAttribute('position').getY(i);
      const u = THREE.MathUtils.clamp((0.1 - y) / 0.2, 0, 1);
      fiberU[i] = u;
      skinIndices[i * 4] = spineIdx;
      skinIndices[i * 4 + 1] = armIdx;
      skinWeights[i * 4] = u < 0.5 ? 1 : 0;
      skinWeights[i * 4 + 1] = u < 0.5 ? 0 : 1;
    }
    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const mesh = new THREE.SkinnedMesh(geom, new THREE.MeshStandardMaterial());
    mesh.bind(skeleton);

    expect(smoothMuscleSkinWeights(mesh, 'deltoid_lateral', 'l', fiberU)).toBe(true);
    const sw = geom.getAttribute('skinWeight');
    for (let i = 0; i < n; i++) {
      const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
      expect(sum).toBeCloseTo(1.0, 5);
      if (fiberU[i]! < 0.02) expect(sw.getX(i)).toBeCloseTo(1.0, 4);
      if (fiberU[i]! > 0.98) expect(sw.getY(i)).toBeCloseTo(1.0, 4);
      if (Math.abs(fiberU[i]! - 0.5) < 0.02) {
        expect(sw.getY(i)).toBeGreaterThan(0.4);
        expect(sw.getY(i)).toBeLessThan(0.6);
      }
    }
  });

  it('resolves valid bilateral 3D Line of Pull segments for all 25 muscles and shortens biceps on elbow flexion', () => {
    const { bones } = createVirtualSkeleton();
    for (const muscle of MUSCLES) {
      const segs = resolveMuscleLineOfPull(bones, muscle.id);
      expect(segs.length, `Missing Line of Pull for ${muscle.id}`).toBe(2);
      expect(segs[0]!.length).toBeGreaterThan(0.02);
    }

    const restBiceps = resolveMuscleLineOfPull(bones, 'biceps_brachii', ['l'])[0]!.length;
    const flexed = createNeutralJointPose();
    flexed.leftElbowFlexDeg = 105;
    applyJointPoseToSkeleton(bones, flexed);
    const flexedBiceps = resolveMuscleLineOfPull(bones, 'biceps_brachii', ['l'])[0]!.length;

    expect(flexedBiceps).toBeLessThan(restBiceps * 0.85);
  });
});
