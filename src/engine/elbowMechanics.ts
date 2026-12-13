import { Vector3 } from 'three';
import { getHandWorldPosition, type SkeletonBoneMap } from './ikController';
import { resolveMuscleLineOfPull } from './stretchCalculator';
import type { FreePoseConfig, Side } from '../types/anatomy';

// Illustrative capacities for a static, isolated elbow. They are configurable
// model inputs, not a measurement or a prediction of an individual's strength.
const capacitiesN = { biceps_brachii: 600, brachialis: 700, triceps_brachii: 1100 };

export function axialMomentNm(arm: Vector3, force: Vector3, axis: Vector3) {
  return arm.clone().cross(force).dot(axis);
}

export interface ElbowResult {
  side: Side;
  requiredNm: number;
  residualNm: number;
  muscles: { muscleId: string; armM: number; tensionN: number; activation: number }[];
}

/** Minimise sum of squared activations with 0 <= activation <= 1.
 * For one DOF the optimum is clamp(lambda * capacityMoment, 0, 1).
 * Remove saturated actuators and redistribute the residual until feasible. */
export function solveIsometric(
  requiredNm: number,
  units: { muscleId: string; armM: number; maxN: number }[],
) {
  const muscles = units.map((u) => ({ ...u, tensionN: 0, activation: 0 }));
  let active = muscles.filter((m) => m.armM * requiredNm > 0 && m.maxN > 0);
  let remaining = requiredNm;
  while (active.length) {
    const denominator = active.reduce((sum, m) => sum + (m.armM * m.maxN) ** 2, 0);
    if (denominator < 1e-12) break;
    const lambda = remaining / denominator;
    const saturated = active.filter((m) => lambda * m.armM * m.maxN >= 1);
    if (!saturated.length) {
      for (const m of active) m.activation = lambda * m.armM * m.maxN;
      break;
    }
    for (const m of saturated) {
      m.activation = 1;
      remaining -= m.armM * m.maxN;
    }
    active = active.filter((m) => m.activation < 1);
  }
  for (const m of muscles) m.tensionN = m.maxN * m.activation;
  const residualNm = requiredNm - muscles.reduce((sum, m) => sum + m.tensionN * m.armM, 0);
  return { requiredNm, residualNm, muscles };
}

export function measureElbows(bones: SkeletonBoneMap, pose: FreePoseConfig): ElbowResult[] {
  const { loadPoint, forceDirection, externalForceN } = pose;
  const force = new Vector3(...forceDirection)
    .normalize()
    .multiplyScalar(externalForceN / (loadPoint === 'both_hands' ? 2 : 1));
  const results: ElbowResult[] = [];
  bones.RigRoot?.updateMatrixWorld(true);
  for (const arm of ['left', 'right'] as const) {
    if (loadPoint !== 'both_hands' && loadPoint !== `${arm}_hand`) continue;
    const side = arm === 'left' ? 'l' : 'r';
    const joint = bones[side === 'l' ? 'LeftForeArm' : 'RightForeArm'];
    if (!joint?.parent) continue;
    const axis = new Vector3(-1, 0, 0).transformDirection(joint.parent.matrixWorld);
    const pivot = new Vector3().setFromMatrixPosition(joint.matrixWorld);
    const required = -axialMomentNm(getHandWorldPosition(bones, arm).sub(pivot), force, axis);
    const units = Object.entries(capacitiesN).flatMap(([muscleId, maxN]) => {
      const line = resolveMuscleLineOfPull(bones, muscleId, [side])[0];
      if (!line) return [];
      const direction = line.points.at(-2)!.clone().sub(line.insertionWorld).normalize();
      const armM = axialMomentNm(line.insertionWorld.clone().sub(pivot), direction, axis);
      // A straight chord may cross the pivot at extreme flexion. Reject a
      // reversed actuator instead of reclassifying a flexor as an extensor.
      const valid = muscleId === 'triceps_brachii' ? armM < 0 : armM > 0;
      return valid ? [{ muscleId, maxN, armM }] : [];
    });
    results.push({ side, ...solveIsometric(required, units) });
  }
  return results;
}
