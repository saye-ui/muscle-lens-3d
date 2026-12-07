import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXERCISES, getExerciseById, MUSCLES } from '../src/data/catalog';
import {
  applyFreePoseIK,
  BONE_NAMES,
  createRestFreePose,
  createVirtualSkeleton,
  FOOT_SOLE_HEIGHT,
  ROM_LIMITS,
} from '../src/engine/ikController';
import { computeMuscleStretches, MUSCLE_ANCHORS } from '../src/engine/stretchCalculator';
import {
  estimateLiveTorqueActivation,
  estimatePresetDynamicActivation,
  EXERCISE_LOAD_BY_ID,
  TORQUE_RULES,
} from '../src/engine/torqueEstimator';

describe('Phase 3 Biomechanics Data Integrity', () => {
  it('defines anatomical anchors for all 25 canonical muscles using valid bones', () => {
    const canonicalIds = MUSCLES.map((m) => m.id).sort();
    const anchorIds = MUSCLE_ANCHORS.map((a) => a.muscleId).sort();
    expect(anchorIds).toEqual(canonicalIds);

    const validBones = new Set<string>(BONE_NAMES);
    for (const anchor of MUSCLE_ANCHORS) {
      expect(validBones.has(anchor.originBone), `Invalid origin bone ${anchor.originBone}`).toBe(true);
      expect(validBones.has(anchor.insertionBone), `Invalid insertion bone ${anchor.insertionBone}`).toBe(true);
    }
  });

  it('references only canonical muscle IDs in torqueRules.json and covers all 12 exercises in exerciseLoads.json', () => {
    const validMuscles = new Set(MUSCLES.map((m) => m.id));
    for (const [dof, entries] of Object.entries(TORQUE_RULES)) {
      expect(entries.length, `Empty DOF rule ${dof}`).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(validMuscles.has(entry.muscleId), `Unknown muscle ${entry.muscleId} in ${dof}`).toBe(true);
      }
    }

    for (const ex of EXERCISES) {
      expect(EXERCISE_LOAD_BY_ID[ex.id], `Missing load profile for ${ex.id}`).toBeDefined();
    }
  });
});

describe('Phase 3 IK Controller & ROM Limits', () => {
  it('enforces physiological ROM limits under extreme unreachable drag targets', () => {
    const { bones } = createVirtualSkeleton();
    const pose = createRestFreePose();
    pose.targets.leftHand = [3.5, 4.0, -3.0];
    pose.targets.rightHand = [-3.5, -2.0, -2.5];
    pose.targets.leftFoot = [2.0, 2.5, -2.0];
    pose.pinFeet = false;

    applyFreePoseIK(bones, pose);

    const leftFore = new THREE.Euler().setFromQuaternion(bones.LeftForeArm!.quaternion, 'XYZ');
    expect(leftFore.x).toBeGreaterThanOrEqual(ROM_LIMITS.elbowX[0] - 1e-4);
    expect(leftFore.x).toBeLessThanOrEqual(ROM_LIMITS.elbowX[1] + 1e-4);
    expect(Math.abs(leftFore.y)).toBeLessThan(1e-4);
    expect(Math.abs(leftFore.z)).toBeLessThan(1e-4);

    const leftArm = new THREE.Euler().setFromQuaternion(bones.LeftArm!.quaternion, 'XYZ');
    expect(leftArm.x).toBeGreaterThanOrEqual(ROM_LIMITS.shoulderX[0] - 1e-4);
    expect(leftArm.x).toBeLessThanOrEqual(ROM_LIMITS.shoulderX[1] + 1e-4);
    expect(leftArm.z).toBeLessThanOrEqual(ROM_LIMITS.shoulderAbd[1] + 1e-4);

    const leftLeg = new THREE.Euler().setFromQuaternion(bones.LeftLeg!.quaternion, 'XYZ');
    expect(leftLeg.x).toBeGreaterThanOrEqual(ROM_LIMITS.kneeX[0] - 1e-4);
    expect(leftLeg.x).toBeLessThanOrEqual(ROM_LIMITS.kneeX[1] + 1e-4);
    expect(Math.abs(leftLeg.z)).toBeLessThan(1e-4);
  });

  it('pins both feet to ground and flexes knees naturally when hips are lowered into a squat', () => {
    const { bones } = createVirtualSkeleton();
    const pose = createRestFreePose();
    pose.targets.hips = [0, 0.64, -0.14];
    pose.torsoPitchDeg = 22;
    pose.pinFeet = true;

    const achieved = applyFreePoseIK(bones, pose);
    expect(Math.abs(achieved.leftFoot[1] - FOOT_SOLE_HEIGHT)).toBeLessThan(0.03);
    expect(Math.abs(achieved.rightFoot[1] - FOOT_SOLE_HEIGHT)).toBeLessThan(0.03);

    const leftKnee = new THREE.Euler().setFromQuaternion(bones.LeftLeg!.quaternion, 'XYZ');
    expect(THREE.MathUtils.radToDeg(leftKnee.x)).toBeGreaterThan(45);
  });
});

describe('Phase 3 Stretch Calculator', () => {
  it('reports neutral (~0% strain) for all 25 muscles at neutral standing pose', () => {
    const { bones } = createVirtualSkeleton();
    const stretches = computeMuscleStretches(bones);
    expect(stretches).toHaveLength(25);
    for (const item of stretches) {
      expect(Math.abs(item.strain)).toBeLessThan(0.01);
      expect(item.status).toBe('neutral');
    }
  });

  it('detects biceps shortening & triceps stretching during deep elbow flexion', () => {
    const { bones } = createVirtualSkeleton();
    bones.LeftForeArm!.quaternion.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(-115), 0, 0));
    bones.RightForeArm!.quaternion.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(-115), 0, 0));
    bones.RigRoot!.updateMatrixWorld(true);

    const stretches = computeMuscleStretches(bones);
    const byId = Object.fromEntries(stretches.map((s) => [s.muscleId, s]));

    expect(byId.biceps_brachii!.strain).toBeLessThan(-0.06);
    expect(byId.biceps_brachii!.status).toBe('shortened');
    expect(byId.triceps_brachii!.strain).toBeGreaterThan(0.06);
    expect(byId.triceps_brachii!.status).toBe('stretched');
  });

  it('detects latissimus_dorsi & teres_major stretch when raising arms overhead', () => {
    const { bones } = createVirtualSkeleton();
    bones.LeftArm!.quaternion.setFromEuler(new THREE.Euler(-0.35, 0, THREE.MathUtils.degToRad(120)));
    bones.RightArm!.quaternion.setFromEuler(new THREE.Euler(-0.35, 0, THREE.MathUtils.degToRad(-120)));
    bones.RigRoot!.updateMatrixWorld(true);

    const stretches = computeMuscleStretches(bones);
    const byId = Object.fromEntries(stretches.map((s) => [s.muscleId, s]));

    expect(byId.latissimus_dorsi!.strain).toBeGreaterThan(0.08);
    expect(byId.teres_major!.strain).toBeGreaterThan(0.06);
  });
});

describe('Phase 3 Full-Chain Torque Estimator (tau = r x F)', () => {
  it('switches primary agonist from biceps to triceps at identical 90° elbow flexion when force reverses downward -> upward', () => {
    const { bones } = createVirtualSkeleton();
    bones.LeftForeArm!.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    bones.RightForeArm!.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    bones.RigRoot!.updateMatrixWorld(true);

    const curlResult = estimateLiveTorqueActivation(bones, {
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
      torsoGravityWeight: 0,
    });
    const pushdownResult = estimateLiveTorqueActivation(bones, {
      loadPoint: 'both_hands',
      forceDirection: [0, 1, 0],
      torsoGravityWeight: 0,
    });

    const curlSum = curlResult.reduce((s, r) => s + r.weight, 0);
    const pushSum = pushdownResult.reduce((s, r) => s + r.weight, 0);
    expect(curlSum).toBe(100);
    expect(pushSum).toBe(100);

    expect(curlResult[0]!.muscleId).toBe('biceps_brachii');
    expect(curlResult.some((r) => r.muscleId === 'triceps_brachii' && r.role === 'primary')).toBe(
      false,
    );

    expect(pushdownResult[0]!.muscleId).toBe('triceps_brachii');
    expect(pushdownResult.some((r) => r.muscleId === 'biceps_brachii' && r.role === 'primary')).toBe(
      false,
    );
  });

  it('propagates downward hand load through the full kinetic chain to erector_spinae, gluteus_maximus, and hamstrings when hinged forward', () => {
    const { bones } = createVirtualSkeleton();
    const pose = createRestFreePose();
    pose.torsoPitchDeg = 52;
    pose.targets.hips = [0, 0.9, -0.15];
    pose.targets.leftHand = [0.24, 0.72, 0.34];
    pose.targets.rightHand = [-0.24, 0.72, 0.34];
    applyFreePoseIK(bones, pose);

    const result = estimateLiveTorqueActivation(bones, {
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
      torsoGravityWeight: 0.25,
    });

    const total = result.reduce((s, r) => s + r.weight, 0);
    expect(total).toBe(100);

    const activeIds = new Set(result.map((r) => r.muscleId));
    expect(activeIds.has('erector_spinae')).toBe(true);
    expect(activeIds.has('gluteus_maximus')).toBe(true);
    expect(activeIds.has('hamstrings')).toBe(true);
  });

  it('produces dynamic 100%-normalized preset activation that shifts across rep depth', () => {
    const squat = getExerciseById('barbell_back_squat');
    const { bones } = createVirtualSkeleton();

    // Standing top (phase = 0)
    const topRes = estimatePresetDynamicActivation(squat, bones, 0.0, 'eccentric');
    expect(topRes.reduce((s, r) => s + r.weight, 0)).toBe(100);

    // Deep squat bottom (phase = 0.5)
    const pose = createRestFreePose();
    pose.targets.hips = [0, 0.62, -0.18];
    pose.torsoPitchDeg = 25;
    applyFreePoseIK(bones, pose);
    const bottomRes = estimatePresetDynamicActivation(squat, bones, 0.5, 'concentric');
    expect(bottomRes.reduce((s, r) => s + r.weight, 0)).toBe(100);

    const topMap = Object.fromEntries(topRes.map((r) => [r.muscleId, r.weight]));
    const botMap = Object.fromEntries(bottomRes.map((r) => [r.muscleId, r.weight]));
    const totalDiff = squat.muscles.reduce(
      (sum, m) => sum + Math.abs((topMap[m.muscleId] ?? 0) - (botMap[m.muscleId] ?? 0)),
      0,
    );
    expect(totalDiff).toBeGreaterThan(0);
  });
});
