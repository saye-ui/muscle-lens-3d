import * as THREE from 'three';
import exerciseLoadsRaw from '../data/exerciseLoads.json';
import torqueRulesRaw from '../data/torqueRules.json';
import type {
  ContractionType,
  ExerciseDefinition,
  ExerciseLoadProfile,
  LiveMuscleActivation,
  LoadPointId,
  MuscleRole,
  TorqueDofId,
  TorqueRulesTable,
  Vec3Tuple,
} from '../types/anatomy';
import {
  getBoneWorldPosition,
  getHandWorldPosition,
  type BoneName,
  type SkeletonBoneMap,
} from './ikController';

export const TORQUE_RULES: TorqueRulesTable = torqueRulesRaw as TorqueRulesTable;

export const EXERCISE_LOAD_PROFILES: ExerciseLoadProfile[] =
  exerciseLoadsRaw as ExerciseLoadProfile[];

export const EXERCISE_LOAD_BY_ID: Record<string, ExerciseLoadProfile> = Object.fromEntries(
  EXERCISE_LOAD_PROFILES.map((p) => [p.exerciseId, p]),
);

export interface TorqueEstimationInput {
  loadPoint: LoadPointId;
  forceDirection: Vec3Tuple;
  loadMagnitude?: number;
  torsoGravityWeight?: number;
  gripBias?: 'neutral' | 'supinated' | 'pronated';
}

interface PointLoad {
  pos: THREE.Vector3;
  force: THREE.Vector3;
  armSide: 'left' | 'right' | 'none';
}

const _worldQuat = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _r = new THREE.Vector3();
const _tauWorld = new THREE.Vector3();
const _reqLocal = new THREE.Vector3();

function getParentWorldQuaternion(bone: THREE.Object3D): THREE.Quaternion {
  const parent = bone.parent;
  if (parent) {
    parent.getWorldQuaternion(_worldQuat);
    return _worldQuat.clone();
  }
  return new THREE.Quaternion();
}

/**
 * Compute required internal muscle torque M_req = -((P_load - P_joint) x F) expressed in the
 * joint's parent local anatomical coordinate frame.
 */
function computeRequiredJointTorqueLocal(
  joint: THREE.Object3D,
  loadPos: THREE.Vector3,
  forceWorld: THREE.Vector3,
): THREE.Vector3 {
  const jointPos = new THREE.Vector3();
  joint.getWorldPosition(jointPos);
  _r.subVectors(loadPos, jointPos);
  _tauWorld.crossVectors(_r, forceWorld);

  const parentQuat = getParentWorldQuaternion(joint);
  _invQuat.copy(parentQuat).invert();
  // Required internal muscle torque opposes external torque: M_req = -tau
  _reqLocal.copy(_tauWorld).negate().applyQuaternion(_invQuat);
  return _reqLocal.clone();
}

function accumulateDof(
  scores: Map<string, number>,
  bestAction: Map<string, { score: number; label: string; role: MuscleRole }>,
  dof: TorqueDofId,
  magnitude: number,
  gripBias?: 'neutral' | 'supinated' | 'pronated',
): void {
  if (magnitude <= 1e-4) return;
  const entries = TORQUE_RULES[dof];
  if (!entries) return;

  for (const entry of entries) {
    let factor = entry.factor;
    if (dof === 'elbow_flex' && gripBias === 'neutral') {
      if (entry.muscleId === 'brachialis') factor *= 1.35;
      if (entry.muscleId === 'forearm_extensors') factor *= 1.45;
      if (entry.muscleId === 'biceps_brachii') factor *= 0.8;
    }

    const contrib = magnitude * factor;
    scores.set(entry.muscleId, (scores.get(entry.muscleId) ?? 0) + contrib);

    const prev = bestAction.get(entry.muscleId);
    if (!prev || contrib > prev.score) {
      bestAction.set(entry.muscleId, {
        score: contrib,
        label: entry.actionLabel,
        role: entry.preferredRole,
      });
    }
  }
}

/**
 * Normalize positive raw scores into integer percentages summing strictly to 100
 * using the largest-remainder (Hamilton) method.
 */
export function normalizeWeightsTo100(items: Array<{ id: string; score: number }>): Map<string, number> {
  const out = new Map<string, number>();
  const valid = items.filter((item) => item.score > 0);
  const total = valid.reduce((sum, item) => sum + item.score, 0);
  if (valid.length === 0 || total <= 1e-9) return out;

  const rawExact = valid.map((item) => {
    const exact = (item.score / total) * 100;
    const floorVal = Math.floor(exact);
    return { id: item.id, floorVal, rem: exact - floorVal };
  });

  let remainder = 100 - rawExact.reduce((sum, r) => sum + r.floorVal, 0);
  rawExact.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < rawExact.length && remainder > 0; i++) {
    rawExact[i]!.floorVal += 1;
    remainder -= 1;
  }

  for (const r of rawExact) {
    if (r.floorVal > 0) {
      out.set(r.id, r.floorVal);
    }
  }
  return out;
}

export function resolveLoadAnchorWorldPositions(
  bones: SkeletonBoneMap,
  loadPoint: LoadPointId,
): THREE.Vector3[] {
  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }
  switch (loadPoint) {
    case 'left_hand':
      return [getHandWorldPosition(bones, 'left')];
    case 'right_hand':
      return [getHandWorldPosition(bones, 'right')];
    case 'both_hands':
      return [getHandWorldPosition(bones, 'left'), getHandWorldPosition(bones, 'right')];
    case 'shoulders':
      return [
        getBoneWorldPosition(bones, 'LeftArm'),
        getBoneWorldPosition(bones, 'RightArm'),
      ];
    case 'pelvis':
      return [getBoneWorldPosition(bones, 'Hips')];
  }
}

/**
 * Teaching score estimator (tau = r x F).
 * Propagates external force(s) from the load contact point through upper limb, spine,
 * hips, knees, and ankles, mapping required counter-torques to all 25 canonical muscles.
 */
export function estimateLiveTorqueActivation(
  bones: SkeletonBoneMap,
  input: TorqueEstimationInput,
): LiveMuscleActivation[] {
  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }

  const fDir = new THREE.Vector3(...input.forceDirection);
  if (fDir.lengthSq() < 1e-6) {
    fDir.set(0, -1, 0);
  } else {
    fDir.normalize();
  }
  const fMag = input.loadMagnitude ?? 1.0;

  // Build contact point loads
  const loads: PointLoad[] = [];
  if (input.loadPoint === 'left_hand') {
    loads.push({
      pos: getHandWorldPosition(bones, 'left'),
      force: fDir.clone().multiplyScalar(fMag),
      armSide: 'left',
    });
  } else if (input.loadPoint === 'right_hand') {
    loads.push({
      pos: getHandWorldPosition(bones, 'right'),
      force: fDir.clone().multiplyScalar(fMag),
      armSide: 'right',
    });
  } else if (input.loadPoint === 'both_hands') {
    loads.push(
      {
        pos: getHandWorldPosition(bones, 'left'),
        force: fDir.clone().multiplyScalar(fMag * 0.5),
        armSide: 'left',
      },
      {
        pos: getHandWorldPosition(bones, 'right'),
        force: fDir.clone().multiplyScalar(fMag * 0.5),
        armSide: 'right',
      },
    );
  } else if (input.loadPoint === 'shoulders') {
    loads.push(
      {
        pos: getBoneWorldPosition(bones, 'LeftArm'),
        force: fDir.clone().multiplyScalar(fMag * 0.5),
        armSide: 'none',
      },
      {
        pos: getBoneWorldPosition(bones, 'RightArm'),
        force: fDir.clone().multiplyScalar(fMag * 0.5),
        armSide: 'none',
      },
    );
  } else {
    loads.push({
      pos: getBoneWorldPosition(bones, 'Hips'),
      force: fDir.clone().multiplyScalar(fMag),
      armSide: 'none',
    });
  }

  const shared = new Map<string, number>();
  const lateral = {left: new Map<string, number>(), right: new Map<string, number>()};
  let scores = shared;
  const bestAction = new Map<string, { score: number; label: string; role: MuscleRole }>();

  const evalArmSide = (side: 'left' | 'right', load: PointLoad) => {
    const isLeft = side === 'left';
    const sideSign = isLeft ? 1 : -1;
    const fore = bones[isLeft ? 'LeftForeArm' : 'RightForeArm'];
    const arm = bones[isLeft ? 'LeftArm' : 'RightArm'];

    if (fore) {
      const mReq = computeRequiredJointTorqueLocal(fore, load.pos, load.force);
      // Forearm X: negative = elbow flexion, positive = elbow extension
      const elbowGain = 1.65;
      if (mReq.x < -0.008) {
        accumulateDof(scores, bestAction, 'elbow_flex', Math.abs(mReq.x) * elbowGain, input.gripBias);
      } else if (mReq.x > 0.008) {
        accumulateDof(scores, bestAction, 'elbow_ext', Math.abs(mReq.x) * elbowGain, input.gripBias);
      }
      // Axial grip/hang load along forearm always recruits forearm flexors mildly
      const gripLoad = load.force.length() * 0.055;
      scores.set('forearm_flexors', (scores.get('forearm_flexors') ?? 0) + gripLoad);
      if (!bestAction.has('forearm_flexors')) {
        bestAction.set('forearm_flexors', {
          score: gripLoad,
          label: '握持抗阻与腕部稳定',
          role: 'stabilizer',
        });
      }
    }

    if (arm) {
      const mReq = computeRequiredJointTorqueLocal(arm, load.pos, load.force);
      const shoulderGain = 1.25;
      // Local X: negative = shoulder flexion, positive = shoulder extension
      if (mReq.x < -0.01) {
        accumulateDof(scores, bestAction, 'shoulder_flex', Math.abs(mReq.x) * shoulderGain);
      } else if (mReq.x > 0.01) {
        accumulateDof(scores, bestAction, 'shoulder_ext', Math.abs(mReq.x) * shoulderGain);
      }
      // Local Y * sideSign: negative = horizontal adduction (chest/front delt), positive = horizontal abduction (rear delt/mid traps)
      const mY = mReq.y * sideSign;
      if (mY < -0.01) {
        accumulateDof(scores, bestAction, 'shoulder_h_add', Math.abs(mY) * shoulderGain * 1.15);
      } else if (mY > 0.01) {
        accumulateDof(scores, bestAction, 'shoulder_h_abd', Math.abs(mY) * shoulderGain * 1.15);
      }
      // Local Z * sideSign: positive = shoulder abduction, negative = shoulder adduction
      const mZ = mReq.z * sideSign;
      if (mZ > 0.01) {
        accumulateDof(scores, bestAction, 'shoulder_abd', Math.abs(mZ) * shoulderGain);
      } else if (mZ < -0.01) {
        accumulateDof(scores, bestAction, 'shoulder_add', Math.abs(mZ) * shoulderGain);
      }
      // Pure vertical downward hang through shoulder recruits upper trapezius mildly (deadlift/carry)
      const armPos = getBoneWorldPosition(bones, isLeft ? 'LeftArm' : 'RightArm');
      const horizLever = Math.hypot(load.pos.x - armPos.x, load.pos.z - armPos.z);
      if (load.force.y < -0.2 && horizLever < 0.22) {
        const hangTrap = Math.abs(load.force.y) * 0.09;
        scores.set('trapezius_upper', (scores.get('trapezius_upper') ?? 0) + hangTrap);
        if (!bestAction.has('trapezius_upper')) {
          bestAction.set('trapezius_upper', {
            score: hangTrap,
            label: '等长承托肩带悬吊负荷',
            role: 'stabilizer',
          });
        }
      }
    }
  };

  for (const load of loads) {
    if (load.armSide === 'left' || load.armSide === 'right') {
      scores = lateral[load.armSide];
      evalArmSide(load.armSide, load);
      scores = shared;
    }
  }

  // Propagate total external load + optional upper-body bodyweight through full trunk & lower-limb kinetic chain
  const trunkLoads: Array<{ pos: THREE.Vector3; force: THREE.Vector3 }> = loads.map((l) => ({
    pos: l.pos,
    force: l.force,
  }));

  const torsoGravityWeight = input.torsoGravityWeight ?? 0.2;
  const spineBone = bones.Spine;
  if (spineBone && torsoGravityWeight > 0) {
    const chestPos = new THREE.Vector3(0, 0.24, 0.02).applyMatrix4(spineBone.matrixWorld);
    trunkLoads.push({
      pos: chestPos,
      force: new THREE.Vector3(0, -torsoGravityWeight, 0),
    });
  }

  // Detect horizontal body postures (prone / supine / side-lying)
  const rigEuler = new THREE.Euler();
  if (bones.RigRoot) {
    rigEuler.setFromQuaternion(bones.RigRoot.quaternion, 'XYZ');
  }
  const isProneHorizontal = rigEuler.x > 0.7;
  const isSupineHorizontal = rigEuler.x < -0.7;
  const isSideLying = !isProneHorizontal && !isSupineHorizontal && Math.abs(rigEuler.z) > 0.7;

  if (isSideLying) {
    // Side plank / lateral stability: gravity pulls pelvis sideways -> strong obliques + gluteus medius
    accumulateDof(scores, bestAction, 'spine_lat', 0.92);
    accumulateDof(scores, bestAction, 'hip_abd', 0.52);
    accumulateDof(scores, bestAction, 'shoulder_abd', 0.25);
  } else if (isProneHorizontal) {
    if (input.loadPoint === 'shoulders' && fDir.y < -0.3) {
      // Prone back extension / superman against downward gravity on upper back
      accumulateDof(scores, bestAction, 'spine_ext', 0.95);
      accumulateDof(scores, bestAction, 'hip_ext', 0.55);
      accumulateDof(scores, bestAction, 'shoulder_h_abd', 0.25);
    } else if (input.loadPoint === 'pelvis') {
      // Forearm plank: gravity pulls pelvis down between forearms & toes -> anti-extension core
      accumulateDof(scores, bestAction, 'spine_flex', 0.95);
      accumulateDof(scores, bestAction, 'hip_ext', 0.35);
      accumulateDof(scores, bestAction, 'shoulder_flex', 0.3);
      accumulateDof(scores, bestAction, 'knee_ext', 0.2);
    } else {
      // Prone hands loaded (e.g., push-up or prone row): arms already evaluated above, add anti-extension core
      accumulateDof(scores, bestAction, 'spine_flex', 0.35);
      accumulateDof(scores, bestAction, 'hip_ext', 0.16);
    }
  } else if (isSupineHorizontal) {
    if (input.loadPoint === 'pelvis') {
      // Supine glute bridge / hip thrust against downward gravity on pelvis
      accumulateDof(scores, bestAction, 'hip_ext', 1.05);
      accumulateDof(scores, bestAction, 'spine_ext', 0.28);
      accumulateDof(scores, bestAction, 'knee_flex', 0.22);
    } else if (input.loadPoint === 'shoulders') {
      // Supine crunch / trunk flexion against downward gravity on upper torso
      accumulateDof(scores, bestAction, 'spine_flex', 1.05);
      accumulateDof(scores, bestAction, 'hip_flex', 0.25);
    }
    // Supine hands loaded (bench press / fly): upper-limb horizontal adduction & elbow extension already computed above
  } else {
    // Standing / seated upright or hinged closed kinetic chain: Spine -> Hips -> Knees -> Ankles
    const sumTorqueAt = (boneName: BoneName): THREE.Vector3 => {
      const bone = bones[boneName];
      const total = new THREE.Vector3();
      if (!bone) return total;
      for (const tl of trunkLoads) {
        total.add(computeRequiredJointTorqueLocal(bone, tl.pos, tl.force));
      }
      return total;
    };

    // 1. Spine (lumbar/thoracic stabilization)
    const mSpine = sumTorqueAt('Spine');
    const spineGain = 0.72;
    if (mSpine.x < -0.015) {
      accumulateDof(scores, bestAction, 'spine_ext', Math.abs(mSpine.x) * spineGain);
    } else if (mSpine.x > 0.015) {
      accumulateDof(scores, bestAction, 'spine_flex', Math.abs(mSpine.x) * spineGain);
    }
    const latSpine = Math.hypot(mSpine.y, mSpine.z);
    if (latSpine > 0.02) {
      accumulateDof(scores, bestAction, 'spine_lat', latSpine * spineGain * 0.85);
    }

    // 2. Hips (pelvic hip-hinge extension/flexion)
    const mHips = sumTorqueAt('Hips');
    const hipGain = 0.85;
    if (mHips.x < -0.02) {
      accumulateDof(scores, bestAction, 'hip_ext', Math.abs(mHips.x) * hipGain);
    } else if (mHips.x > 0.02) {
      accumulateDof(scores, bestAction, 'hip_flex', Math.abs(mHips.x) * hipGain);
    }
    if (Math.abs(mHips.z) > 0.025) {
      accumulateDof(scores, bestAction, 'hip_abd', Math.abs(mHips.z) * hipGain * 0.75);
    }

    // 3. Knees (closed-chain squat / deadlift knee extension torque)
    const evalLowerLimb = (side: 'left' | 'right') => {
      const legBone = bones[side === 'left' ? 'LeftLeg' : 'RightLeg'];
      const footBone = bones[side === 'left' ? 'LeftFoot' : 'RightFoot'];
      const sideSign = side === 'left' ? 1 : -1;

      if (legBone) {
        const kneePos = new THREE.Vector3();
        legBone.getWorldPosition(kneePos);
        let tauKneeX = 0;
        for (const tl of trunkLoads) {
          // Each leg carries roughly half of closed-chain load
          _r.subVectors(tl.pos, kneePos);
          _tauWorld.crossVectors(_r, tl.force);
          tauKneeX += -_tauWorld.x * 0.5;
        }
        // In standing closed chain: positive required X torque extends the knee (quadriceps)
        if (tauKneeX > 0.015) {
          accumulateDof(scores, bestAction, 'knee_ext', tauKneeX * 0.95);
        } else if (tauKneeX < -0.025) {
          accumulateDof(scores, bestAction, 'knee_flex', Math.abs(tauKneeX) * 0.55);
        }
      }

      if (footBone) {
        const anklePos = new THREE.Vector3();
        footBone.getWorldPosition(anklePos);
        let tauAnkleX = 0;
        for (const tl of trunkLoads) {
          _r.subVectors(tl.pos, anklePos);
          _tauWorld.crossVectors(_r, tl.force);
          tauAnkleX += -_tauWorld.x * 0.5;
        }
        // Plantarflexion required when COM/load sits anterior to ankle joint (negative required X torque)
        if (tauAnkleX < -0.015) {
          accumulateDof(scores, bestAction, 'ankle_plantar', Math.abs(tauAnkleX) * 0.35);
        }
      }

      // Check hip abduction stability when single-sided load creates frontal-plane tilt
      const upLegBone = bones[side === 'left' ? 'LeftUpLeg' : 'RightUpLeg'];
      if (upLegBone && (input.loadPoint === 'left_hand' || input.loadPoint === 'right_hand')) {
        const hipPos = new THREE.Vector3();
        upLegBone.getWorldPosition(hipPos);
        let tauZ = 0;
        for (const tl of trunkLoads) {
          _r.subVectors(tl.pos, hipPos);
          _tauWorld.crossVectors(_r, tl.force);
          tauZ += -_tauWorld.z * 0.5;
        }
        if (tauZ * sideSign > 0.02) {
          accumulateDof(scores, bestAction, 'hip_abd', Math.abs(tauZ) * 0.45);
        }
      }
    };

    for (const side of ['left','right'] as const) {
      scores = lateral[side];
      evalLowerLimb(side);
    }
  }

  scores = new Map(shared);
  for (const side of Object.values(lateral)) {
    for (const [id, contribution] of side) scores.set(id, (scores.get(id) ?? 0) + contribution);
  }
  // Filter out tiny noise (< 2.5% of max or total) and cap to top 8 active muscles for clean readability
  const entries = [...scores.entries()]
    .filter(([, s]) => s > 0.004)
    .sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    return [];
  }

  const totalRaw = entries.reduce((sum, [, s]) => sum + s, 0);
  const kept = entries.filter(([, s], idx) => idx < 8 && (s / totalRaw >= 0.025 || idx < 3));
  const normalized = normalizeWeightsTo100(kept.map(([id, score]) => ({ id, score })));

  const results: LiveMuscleActivation[] = [];
  for (const [muscleId, rawScore] of kept) {
    const weight = normalized.get(muscleId) ?? 0;
    if (weight <= 0) continue;
    const meta = bestAction.get(muscleId);
    let role: MuscleRole = meta?.role ?? 'synergist';
    if (weight >= 22) {
      role = 'primary';
    } else if (weight >= 10 && role !== 'stabilizer') {
      role = 'synergist';
    } else if (weight < 8) {
      role = 'stabilizer';
    }

    const baseline = (shared.get(muscleId) ?? 0) / 2;
    const left = baseline + (lateral.left.get(muscleId) ?? 0);
    const right = baseline + (lateral.right.get(muscleId) ?? 0);
    results.push({
      source: 'rules',
      sideWeights: {l: weight * left / rawScore, r: weight * right / rawScore},
      muscleId,
      role,
      weight,
      rawScore,
      actionLabel: meta?.label ?? '实时抗力矩发力',
    });
  }

  results.sort((a, b) => b.weight - a.weight);
  return results;
}

/**
 * Compute relative teaching weights for a preset exercise at the current
 * animated frame by combining live joint torque demands (tau = r x F) with the exercise's
 * canonical anatomical muscle catalog and concentric/eccentric phase modulation.
 */
export function estimatePresetDynamicActivation(
  exercise: ExerciseDefinition,
  bones: SkeletonBoneMap,
  phase: number,
  contractionType: ContractionType,
): LiveMuscleActivation[] {
  const loadProfile = EXERCISE_LOAD_BY_ID[exercise.id];
  const liveTorque = loadProfile
    ? estimateLiveTorqueActivation(bones, {
        loadPoint: loadProfile.loadPoint,
        forceDirection: loadProfile.forceDirection,
        loadMagnitude: loadProfile.loadMagnitude,
        torsoGravityWeight: loadProfile.torsoGravityWeight,
        gripBias: loadProfile.gripBias,
      })
    : [];

  if (!liveTorque.length) {
    return exercise.muscles.map(m => ({
      muscleId:m.muscleId, role:m.role, weight:m.weight, rawScore:0,
      source:'fallback', actionLabel:'当前姿态缺少有效力矩，仅显示动作教学参考',
    }));
  }
  const torqueByMuscle = new Map<string, number>();
  const maxTorque = liveTorque.reduce((m, item) => Math.max(m, item.rawScore), 0.001);
  for (const item of liveTorque) {
    torqueByMuscle.set(item.muscleId, item.rawScore / maxTorque);
  }

  // Smooth rep intensity curve (peaks near deepest mechanical lever arm around phase 0.5)
  const depth = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const phaseMod =
    contractionType === 'concentric' ? 1.18 : contractionType === 'eccentric' ? 0.88 : 1.0;

  const blended = exercise.muscles.map((m) => {
    const liveNorm = torqueByMuscle.get(m.muscleId) ?? 0;
    // Blend canonical baseline with live joint torque demand so percentages shift meaningfully
    // across the rep range (e.g., deadlift bottom vs lockout, squat bottom vs standing)
    const rolePhaseSensitivity =
      m.role === 'primary'
        ? phaseMod * (0.68 + 0.55 * depth)
        : m.role === 'synergist'
          ? 0.78 + 0.42 * depth
          : 0.92 + 0.16 * (1 - depth);

    const torqueBoost = 0.45 + 1.35 * liveNorm;
    const score = m.weight * rolePhaseSensitivity * torqueBoost;
    return { id: m.muscleId, score, meta: m };
  });

  const normalized = normalizeWeightsTo100(blended.map((b) => ({ id: b.id, score: b.score })));
  const activePhase =
    exercise.phases.find((p) => phase >= p.range[0] && phase <= p.range[1]) ?? exercise.phases[0];

  return blended
    .map((b) => ({
      source: 'preset' as const,
      muscleId: b.id,
      role: b.meta.role,
      weight: normalized.get(b.id) ?? 0,
      rawScore: b.score,
      actionLabel: (activePhase && b.meta.phaseActions[activePhase.id]) || activePhase?.label || '发力中',
    }))
    .sort((a, b) => b.weight - a.weight);
}
