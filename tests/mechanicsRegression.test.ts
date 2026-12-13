import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeAll, beforeEach } from 'vitest';
import {
  AnimationMixer,
  Matrix4,
  MeshStandardMaterial,
  SkinnedMesh,
  Vector3,
  LoopOnce,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getExerciseById, MUSCLES } from '../src/data/catalog';
import { normalizeAnimationClip } from '../src/engine/animationLoader';
import { axialMomentNm, measureElbows, solveIsometric } from '../src/engine/elbowMechanics';
import { driveSecondaryJoints } from '../src/engine/functionalRig';
import {
  applyJointPoseToSkeleton,
  createNeutralJointPose,
  createRestFreePose,
  getHandWorldPosition,
  indexSkeletonBones,
} from '../src/engine/ikController';
import { syncAnatomyMaterials } from '../src/engine/materialController';
import { indexAndValidateScene } from '../src/engine/meshValidator';
import { dualQuaternionSkinPoint } from '../src/engine/muscleDeformer';
import { computeMuscleStretches } from '../src/engine/stretchCalculator';
import {
  estimateLiveTorqueActivation,
  estimatePresetDynamicActivation,
} from '../src/engine/torqueEstimator';

function load(id: string) {
  const data = readFileSync(`public/models/${id}.glb`);
  return new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
}
async function model() {
  const { scene } = await load('human_muscles_v1');
  const index = indexAndValidateScene(
    scene,
    MUSCLES.map((m) => m.id),
  );
  return { scene, index, bones: indexSkeletonBones(scene) };
}

// Replay the biceps vertex transform and integrate the closed surface, in cubic metres.
function volume(mesh: SkinnedMesh, amount: number) {
  const g = mesh.geometry,
    ix = g.index!;
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    belly = g.getAttribute('aBellyWeight');
  const ids = g.getAttribute('skinIndex'),
    weights = g.getAttribute('skinWeight');
  const matrices = mesh.skeleton.bones.map((b, i) =>
    new Matrix4().multiplyMatrices(b.matrixWorld, mesh.skeleton.boneInverses[i]!),
  );
  const slots = [0, 1, 2, 3];
  const vertices = Array.from({ length: p.count }, (_, i) => {
    const v = new Vector3()
      .fromBufferAttribute(p, i)
      .addScaledVector(new Vector3().fromBufferAttribute(n, i).normalize(), amount * belly.getX(i))
      .applyMatrix4(mesh.bindMatrix);
    return dualQuaternionSkinPoint(
      v,
      slots.map((k) => matrices[ids.getComponent(i, k)]!),
      slots.map((k) => weights.getComponent(i, k)),
    )
      .applyMatrix4(mesh.bindMatrixInverse)
      .applyMatrix4(mesh.matrixWorld);
  });
  let total = 0;
  const cross = new Vector3();
  for (let i = 0; i < ix.count; i += 3)
    total += vertices[ix.getX(i)]!.dot(
      cross.crossVectors(vertices[ix.getX(i + 1)]!, vertices[ix.getX(i + 2)]!),
    );
  return total / 6;
}

describe('published anatomy and animations', () => {
  let rig: Awaited<ReturnType<typeof model>>;
  beforeAll(async () => {
    rig = await model();
  });
  beforeEach(() => {
    applyJointPoseToSkeleton(rig.bones, createNeutralJointPose());
  });
  it.each(['left', 'right'] as const)(
    'isolates %s curls and limits biceps volume drift',
    (side) => {
      const { bones, scene, index } = rig;
      const active = side === 'left' ? 'l' : 'r',
        passive = active === 'l' ? 'r' : 'l';
      const mesh = (suffix: string) =>
        scene.getObjectByName('biceps_brachii_' + suffix) as SkinnedMesh;
      const mat = (suffix: string) => mesh(suffix).material as MeshStandardMaterial;
      const rest = volume(mesh(active), 0),
        other = volume(mesh(passive), 0);
      expect(rest).toBeGreaterThan(0);
      for (const flex of [0, 45, 90, 120, 140]) {
        applyJointPoseToSkeleton(bones, {
          ...createNeutralJointPose(),
          [`${side}ElbowFlexDeg`]: flex,
        });
        const liveStretches = computeMuscleStretches(bones);
        const liveActivations = estimateLiveTorqueActivation(bones, {
          loadPoint: `${side}_hand`,
          forceDirection: [0, -1, 0],
          torsoGravityWeight: 0.22,
        });
        syncAnatomyMaterials(index, {
          exercise: getExerciseById('dumbbell_bicep_curl'),
          contractionType: 'isometric',
          hoveredMuscleId: null,
          selectedMuscleId: null,
          showSkeleton: true,
          hideInactiveMuscles: false,
          peelSuperficial: false,
          inactiveOpacity: 0.4,
          pulseFactor: 0.35,
          bulgeIntensity: 1,
          liveActivations,
          liveStretches,
        });
        const amount = mat(active).userData.bulgeUniform.value;
        expect(Math.abs(volume(mesh(active), amount) / rest - 1)).toBeLessThan(0.05);
        expect(mat(passive).userData.bulgeUniform.value).toBeCloseTo(0, 8);
        expect(volume(mesh(passive), mat(passive).userData.bulgeUniform.value) / other).toBeCloseTo(
          1,
          6,
        );
        if (flex === 90) {
          expect(amount).toBeGreaterThan(0);
          expect(mat(active).color.equals(mat(passive).color)).toBe(false);
          const strains = liveStretches.filter((m) => m.muscleId === 'biceps_brachii');
          expect(strains.find((m) => m.side === active)?.strain).toBeLessThan(-0.15);
          expect(strains.find((m) => m.side === passive)?.strain).toBeCloseTo(0, 5);
        }
      }
    },
  );
  it('moves only the raised shoulder and retains normalized weights', () => {
    const { scene, bones, index } = rig;
    applyJointPoseToSkeleton(bones, { ...createNeutralJointPose(), leftArmAbdDeg: 120 });
    expect(bones.LeftScapula!.rotation.z).toBeGreaterThan(0.1);
    expect(bones.RightScapula!.rotation.z).toBeCloseTo(0);
    const cage = scene.getObjectByName('bone_spine_ribcage') as SkinnedMesh;
    const assigned = new Set(
      Array.from(
        cage.geometry.getAttribute('skinIndex').array,
        (i) => cage.skeleton.bones[i]?.name,
      ),
    );
    for (const name of ['LeftScapula', 'RightScapula', 'LeftClavicle', 'RightClavicle', 'Lumbar'])
      expect(assigned.has(name)).toBe(true);
    for (const mesh of index.allMuscleMeshes) {
      const w = mesh.geometry.getAttribute('skinWeight');
      let worst = 0;
      for (let i = 0; i < w.count; i++)
        worst = Math.max(worst, Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1));
      expect(worst, mesh.name).toBeLessThan(0.0001);
      if (mesh.name.startsWith('deltoid_')) {
        const dome = mesh.geometry.getAttribute('aDomeWeight').array;
        expect(Math.min(...dome)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...dome)).toBeGreaterThan(0.9);
      }
    }
  });
  it('splits the same hand load across both elbows and reverses the demand with force direction', () => {
    const { bones } = rig;
    applyJointPoseToSkeleton(bones, {
      ...createNeutralJointPose(),
      leftElbowFlexDeg: 90,
      rightElbowFlexDeg: 90,
    });
    const pose = { ...createRestFreePose(), externalForceN: 50, loadPoint: 'both_hands' as const };
    const both = measureElbows(bones, pose),
      single = measureElbows(bones, { ...pose, loadPoint: 'left_hand' });
    expect(both).toHaveLength(2);
    expect(single).toHaveLength(1);
    expect(single[0]!.requiredNm).toBeGreaterThan(10);
    expect(single[0]!.residualNm).toBeCloseTo(0);
    for (const elbow of both) expect(elbow.requiredNm * 2).toBeCloseTo(single[0]!.requiredNm);
    expect(measureElbows(bones, { ...pose, forceDirection: [0, 1, 0] })[0]!.requiredNm).toBeCloseTo(
      -both[0]!.requiredNm,
    );
  });
  const grip: Record<string, number> = {
    barbell_bench_press: 0.77,
    lat_pulldown: 0.96,
    overhead_press: 0.72,
    bent_over_row: 0.65,
    parallel_bar_dip: 0.66,
  };
  const planted = [
    'barbell_back_squat',
    'romanian_deadlift',
    'conventional_deadlift',
    'bent_over_row',
  ];
  it.each([...new Set([...Object.keys(grip), ...planted, 'standing_calf_raise'])])(
    'keeps %s contacts between keys',
    async (id) => {
      const { scene, bones } = rig;
      const clip = normalizeAnimationClip((await load('animations/' + id)).animations[0]!, scene);
      const mixer = new AnimationMixer(scene),
        action = mixer.clipAction(clip);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const first = new Map<string, Vector3>();
      let maxError = 0;
      function fixed(key: string, p: Vector3) {
        if (!first.has(key)) first.set(key, p);
        maxError = Math.max(maxError, p.distanceTo(first.get(key)!));
      }
      try {
        for (let i = 0; i <= 192; i++) {
          mixer.setTime((clip.duration * i) / 192);
          driveSecondaryJoints(bones);
          scene.updateMatrixWorld(true);
          const left = getHandWorldPosition(bones, 'left'),
            right = getHandWorldPosition(bones, 'right');
          if (id === 'overhead_press' || id === 'lat_pulldown') {
            // The bar must pass in front of the face and finish above the head.
            const top = id === 'overhead_press' ? i === 96 : i === 0;
            for (const hand of [left, right]) {
              expect(hand.z).toBeGreaterThan(-0.01);
              if (hand.y > 1.55 && hand.y < 1.8) expect(hand.z).toBeGreaterThan(0.12);
              if (top) expect(hand.y).toBeGreaterThan(1.9);
            }
          }
          if (grip[id]) maxError = Math.max(maxError, Math.abs(left.distanceTo(right) - grip[id]!));
          if (id === 'parallel_bar_dip') {
            fixed('left', left);
            fixed('right', right);
          }
          for (const foot of [bones.LeftFoot!, bones.RightFoot!]) {
            if (planted.includes(id) || id === 'standing_calf_raise') {
              const toe = foot.localToWorld(new Vector3(0, -0.0604, 0.11));
              fixed(foot.name + 'toe', toe);
              maxError = Math.max(maxError, Math.abs(toe.y));
            }
            if (planted.includes(id))
              fixed(foot.name + 'heel', foot.localToWorld(new Vector3(0, -0.0604, -0.03)));
          }
          if (id === 'standing_calf_raise' && i % 48 === 0) {
            const exercise = getExerciseById(id);
            const rows = estimatePresetDynamicActivation(
              exercise,
              bones,
              i / 192,
              i < 96 ? 'concentric' : 'eccentric',
            );
            expect(rows.every((r) => r.source === 'fallback')).toBe(true);
            expect(rows.map((m) => m.weight)).toEqual(exercise.muscles.map((m) => m.weight));
          }
        }
      } finally {
        mixer.stopAllAction();
      }
      expect(maxError).toBeLessThan(0.01);
    },
  );
});

describe('static elbow balance', () => {
  it('uses the signed axial moment in SI units', () => {
    const force = new Vector3(0, -50, 0),
      axis = new Vector3(1, 0, 0),
      lever = new Vector3(0, 0, 0.3);
    expect(axialMomentNm(lever, force, axis)).toBeCloseTo(15);
    expect(axialMomentNm(lever, force.multiplyScalar(2), axis)).toBeCloseTo(30);
    expect(axialMomentNm(lever, force.negate(), axis)).toBeCloseTo(-30);
  });
  it('redistributes load after saturation and reports infeasible torque', () => {
    const units = [
      { muscleId: 'a', armM: 0.04, maxN: 500 },
      { muscleId: 'b', armM: 0.02, maxN: 500 },
    ];
    const feasible = solveIsometric(28, units);
    expect(feasible.muscles.map((m) => m.activation)).toEqual([1, 0.8]);
    expect(feasible.residualNm).toBeCloseTo(0);
    expect(solveIsometric(40, units).residualNm).toBeCloseTo(10);
    expect(solveIsometric(-10, units).residualNm).toBeCloseTo(-10);
    expect(solveIsometric(0, units).muscles.every((m) => m.tensionN === 0)).toBe(true);
  });
});
