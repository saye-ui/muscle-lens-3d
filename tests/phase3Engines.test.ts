import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXERCISES, getExerciseById, MUSCLES } from '../src/data/catalog';
import {
  applyJointPoseToSkeleton,
  BONE_NAMES,
  captureFreePoseFromSkeleton,
  createBodyPosturePreset,
  createNeutralJointPose,
  createVirtualSkeleton,
  FOOT_SOLE_HEIGHT,
  ROM_LIMITS,
  solveHandleDragIntoJointPose,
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
      expect(validBones.has(anchor.originBone), `Invalid origin bone ${anchor.originBone}`).toBe(
        true,
      );
      expect(
        validBones.has(anchor.insertionBone),
        `Invalid insertion bone ${anchor.insertionBone}`,
      ).toBe(true);
    }
  });

  it('references only canonical muscle IDs in torqueRules.json and covers all 12 exercises in exerciseLoads.json', () => {
    const validMuscles = new Set(MUSCLES.map((m) => m.id));
    for (const [dof, entries] of Object.entries(TORQUE_RULES)) {
      expect(entries.length, `Empty DOF rule ${dof}`).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(validMuscles.has(entry.muscleId), `Unknown muscle ${entry.muscleId} in ${dof}`).toBe(
          true,
        );
      }
    }

    for (const ex of EXERCISES) {
      expect(EXERCISE_LOAD_BY_ID[ex.id], `Missing load profile for ${ex.id}`).toBeDefined();
    }
  });
});

describe('Phase 3 Unified 14-Bone FK + IK Controller & Full Body Postures', () => {
  it('enforces physiological ROM limits under extreme unreachable 3D handle drags', () => {
    const { bones } = createVirtualSkeleton();
    let pose = createNeutralJointPose();

    pose = solveHandleDragIntoJointPose(bones, pose, 'leftHand', [3.5, 4.0, -3.0], false, false)
      .jointPose;
    pose = solveHandleDragIntoJointPose(bones, pose, 'leftFoot', [2.0, 2.5, -2.0], false, false)
      .jointPose;

    applyJointPoseToSkeleton(bones, pose);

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

  it('pins both feet to ground and flexes knees naturally when hips handle is dragged down into a squat', () => {
    const { bones } = createVirtualSkeleton();
    const neutral = createNeutralJointPose();

    const { jointPose } = solveHandleDragIntoJointPose(
      bones,
      neutral,
      'hips',
      [0, 0.64, -0.14],
      true,
      true,
    );
    const achieved = applyJointPoseToSkeleton(bones, jointPose);

    expect(Math.abs(achieved.leftFoot[1] - FOOT_SOLE_HEIGHT)).toBeLessThan(0.035);
    expect(Math.abs(achieved.rightFoot[1] - FOOT_SOLE_HEIGHT)).toBeLessThan(0.035);
    expect(jointPose.leftKneeFlexDeg).toBeGreaterThan(45);
    expect(jointPose.rightKneeFlexDeg).toBeGreaterThan(45);
  });

  it('supports seated, squat, supine (lying on back), prone (lying face-down), and side-lying postures with lossless skeleton capture', () => {
    const { bones } = createVirtualSkeleton();

    for (const presetId of ['seated', 'squat', 'supine', 'prone', 'side_lying'] as const) {
      const preset = createBodyPosturePreset(presetId);
      expect(preset.jointPose).toBeDefined();
      applyJointPoseToSkeleton(bones, preset.jointPose!);

      // Capture back from skeleton must preserve supine/prone/side-lying root orientation without snapping upright!
      const captured = captureFreePoseFromSkeleton(bones);
      expect(Math.abs(captured.jointPose.rootPitchDeg - preset.jointPose!.rootPitchDeg)).toBeLessThanOrEqual(
        2,
      );
      expect(Math.abs(captured.jointPose.rootRollDeg - preset.jointPose!.rootRollDeg)).toBeLessThanOrEqual(
        2,
      );
    }

    // Verify prone plank & supine bench press torque estimations
    const pronePreset = createBodyPosturePreset('prone');
    applyJointPoseToSkeleton(bones, pronePreset.jointPose!);
    const plankTorque = estimateLiveTorqueActivation(bones, {
      loadPoint: 'pelvis',
      forceDirection: [0, -1, 0],
    });
    expect(plankTorque.reduce((s, r) => s + r.weight, 0)).toBe(100);
    expect(plankTorque.some((r) => r.muscleId === 'rectus_abdominis')).toBe(true);

    const sidePreset = createBodyPosturePreset('side_lying');
    applyJointPoseToSkeleton(bones, sidePreset.jointPose!);
    const sideTorque = estimateLiveTorqueActivation(bones, {
      loadPoint: 'pelvis',
      forceDirection: [0, -1, 0],
    });
    expect(sideTorque.reduce((s, r) => s + r.weight, 0)).toBe(100);
    expect(sideTorque.some((r) => r.muscleId === 'obliques')).toBe(true);
    expect(sideTorque.some((r) => r.muscleId === 'gluteus_medius')).toBe(true);
  });

  it('allows dragging chest handle to hinge torso and elbow handle to adjust shoulder plane', () => {
    const { bones } = createVirtualSkeleton();
    let pose = createNeutralJointPose();

    pose = solveHandleDragIntoJointPose(bones, pose, 'chest', [0, 1.25, 0.35], true, true)
      .jointPose;
    expect(pose.hipsPitchDeg).toBeGreaterThan(20);

    pose = solveHandleDragIntoJointPose(bones, pose, 'leftHand', [0.26, 1.15, 0.28], true, true)
      .jointPose;
    const beforeAbd = pose.leftArmAbdDeg;
    pose = solveHandleDragIntoJointPose(bones, pose, 'leftElbow', [0.46, 1.22, -0.05], true, true)
      .jointPose;
    expect(pose.leftArmAbdDeg).not.toBe(beforeAbd);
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
    const pose = createNeutralJointPose();
    pose.leftElbowFlexDeg = 115;
    pose.rightElbowFlexDeg = 115;
    applyJointPoseToSkeleton(bones, pose);

    const stretches = computeMuscleStretches(bones);
    const byId = Object.fromEntries(stretches.map((s) => [s.muscleId, s]));

    expect(byId.biceps_brachii!.strain).toBeLessThan(-0.06);
    expect(byId.biceps_brachii!.status).toBe('shortened');
    expect(byId.triceps_brachii!.strain).toBeGreaterThan(0.06);
    expect(byId.triceps_brachii!.status).toBe('stretched');
  });

  it('detects latissimus_dorsi & teres_major stretch when raising arms overhead', () => {
    const { bones } = createVirtualSkeleton();
    const pose = createNeutralJointPose();
    pose.leftArmPitchDeg = -20;
    pose.rightArmPitchDeg = -20;
    pose.leftArmAbdDeg = 120;
    pose.rightArmAbdDeg = 120;
    applyJointPoseToSkeleton(bones, pose);

    const stretches = computeMuscleStretches(bones);
    const byId = Object.fromEntries(stretches.map((s) => [s.muscleId, s]));

    expect(byId.latissimus_dorsi!.strain).toBeGreaterThan(0.08);
    expect(byId.teres_major!.strain).toBeGreaterThan(0.06);
  });
});

describe('Phase 3 Full-Chain Torque Estimator (tau = r x F)', () => {
  it('switches primary agonist from biceps to triceps at identical 90° elbow flexion when force reverses downward -> upward', () => {
    const { bones } = createVirtualSkeleton();
    const pose = createNeutralJointPose();
    pose.leftElbowFlexDeg = 90;
    pose.rightElbowFlexDeg = 90;
    applyJointPoseToSkeleton(bones, pose);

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

    expect(curlResult.reduce((s, r) => s + r.weight, 0)).toBe(100);
    expect(pushdownResult.reduce((s, r) => s + r.weight, 0)).toBe(100);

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
    const pose = createNeutralJointPose();
    pose.hipsPos = [0, 0.9, -0.15];
    pose.hipsPitchDeg = 52;
    pose.leftHipFlexDeg = 68;
    pose.rightHipFlexDeg = 68;
    pose.leftKneeFlexDeg = 18;
    pose.rightKneeFlexDeg = 18;
    pose.leftArmPitchDeg = -55;
    pose.rightArmPitchDeg = -55;
    applyJointPoseToSkeleton(bones, pose);

    const result = estimateLiveTorqueActivation(bones, {
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
      torsoGravityWeight: 0.25,
    });

    expect(result.reduce((s, r) => s + r.weight, 0)).toBe(100);
    const activeIds = new Set(result.map((r) => r.muscleId));
    expect(activeIds.has('erector_spinae')).toBe(true);
    expect(activeIds.has('gluteus_maximus')).toBe(true);
    expect(activeIds.has('hamstrings')).toBe(true);
  });

  it('produces dynamic 100%-normalized preset activation that shifts across rep depth', () => {
    const squat = getExerciseById('barbell_back_squat');
    const { bones } = createVirtualSkeleton();

    const topRes = estimatePresetDynamicActivation(squat, bones, 0.0, 'eccentric');
    expect(topRes.reduce((s, r) => s + r.weight, 0)).toBe(100);

    const squatPreset = createBodyPosturePreset('squat');
    applyJointPoseToSkeleton(bones, squatPreset.jointPose!);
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
