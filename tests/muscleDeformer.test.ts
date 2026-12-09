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
  installBulgeShaderOnMaterial,
  MAX_BULGE_METERS,
  MIN_BULGE_METERS,
  resolveMuscleLineOfPull,
  type BulgeUniformHandle,
} from '../src/engine/muscleDeformer';

describe('Iteration 3.5A: Volume-Preserving Muscle Bulge & Line of Pull', () => {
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

  it('bulges active shortening agonists positively and thins passively stretched antagonists within safe bounds', () => {
    const bicepsPeak = computeMuscleBulgeMeters({
      muscleId: 'biceps_brachii',
      strain: -0.22,
      activationWeight: 55,
      role: 'primary',
      contractionType: 'concentric',
      bulgeIntensity: 1.0,
    });
    expect(bicepsPeak).toBeGreaterThan(0.008);
    expect(bicepsPeak).toBeLessThanOrEqual(MAX_BULGE_METERS);

    const tricepsStretched = computeMuscleBulgeMeters({
      muscleId: 'triceps_brachii',
      strain: 0.24,
      activationWeight: 0,
      role: null,
      contractionType: 'eccentric',
      bulgeIntensity: 1.0,
    });
    expect(tricepsStretched).toBeLessThan(-0.004);
    expect(tricepsStretched).toBeGreaterThanOrEqual(MIN_BULGE_METERS);

    const disabled = computeMuscleBulgeMeters({
      muscleId: 'biceps_brachii',
      strain: -0.25,
      activationWeight: 60,
      role: 'primary',
      contractionType: 'concentric',
      bulgeIntensity: 0,
    });
    expect(disabled).toBe(0);

    // Flat sheet muscles (latissimus_dorsi) deform more subtly than fusiform limb muscles (biceps)
    const latPeak = computeMuscleBulgeMeters({
      muscleId: 'latissimus_dorsi',
      strain: -0.15,
      activationWeight: 45,
      role: 'primary',
      contractionType: 'concentric',
      bulgeIntensity: 1.0,
    });
    expect(latPeak).toBeGreaterThan(0);
    expect(latPeak).toBeLessThan(bicepsPeak);
  });

  it('installs GPU bulge shader uniform on indexed muscle meshes and updates it via syncAnatomyMaterials', () => {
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
    // Idempotent check
    expect(installBulgeShaderOnMaterial(bMat)).toBe(bMat.userData.bulgeUniform);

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
    expect(bBulge).toBeGreaterThan(0.008);
    expect(tBulge).toBeLessThan(-0.003);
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
