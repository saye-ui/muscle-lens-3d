import * as THREE from 'three';
import muscleAnchorsRaw from '../data/muscleAnchors.json';
import type {
  LiveMuscleStretch,
  MuscleAnchorDefinition,
  MuscleStretchStatus,
  Vec3Tuple,
} from '../types/anatomy';
import {
  getRestWorldPosition,
  type BoneName,
  type SkeletonBoneMap,
} from './ikController';

export const MUSCLE_ANCHORS: MuscleAnchorDefinition[] =
  muscleAnchorsRaw as MuscleAnchorDefinition[];

export const STRETCH_THRESHOLD = 0.06;
export const SHORTEN_THRESHOLD = -0.06;

function mirrorBoneName(boneName: string): BoneName {
  if (boneName.startsWith('Left')) {
    return `Right${boneName.slice(4)}` as BoneName;
  }
  if (boneName.startsWith('Right')) {
    return `Left${boneName.slice(5)}` as BoneName;
  }
  return boneName as BoneName;
}

function mirrorOffset(offset: Vec3Tuple): Vec3Tuple {
  return [-offset[0], offset[1], offset[2]];
}

interface CalibratedAnchorPair {
  muscleId: string;
  originBoneL: BoneName;
  originOffsetL: Vec3Tuple;
  insertionBoneL: BoneName;
  insertionOffsetL: Vec3Tuple;
  originBoneR: BoneName;
  originOffsetR: Vec3Tuple;
  insertionBoneR: BoneName;
  insertionOffsetR: Vec3Tuple;
  restLength: number;
}

function buildCalibratedAnchors(): CalibratedAnchorPair[] {
  return MUSCLE_ANCHORS.map((def) => {
    const originBoneL = def.originBone as BoneName;
    const insertionBoneL = def.insertionBone as BoneName;
    const originWorldRest = getRestWorldPosition(originBoneL).add(
      new THREE.Vector3(...def.originOffset),
    );
    const insertionWorldRest = getRestWorldPosition(insertionBoneL).add(
      new THREE.Vector3(...def.insertionOffset),
    );
    const restLength = Math.max(0.02, originWorldRest.distanceTo(insertionWorldRest));

    return {
      muscleId: def.muscleId,
      originBoneL,
      originOffsetL: def.originOffset,
      insertionBoneL,
      insertionOffsetL: def.insertionOffset,
      originBoneR: def.symmetric ? mirrorBoneName(def.originBone) : originBoneL,
      originOffsetR: def.symmetric ? mirrorOffset(def.originOffset) : def.originOffset,
      insertionBoneR: def.symmetric ? mirrorBoneName(def.insertionBone) : insertionBoneL,
      insertionOffsetR: def.symmetric ? mirrorOffset(def.insertionOffset) : def.insertionOffset,
      restLength,
    };
  });
}

const CALIBRATED_ANCHORS = buildCalibratedAnchors();

const _originWorld = new THREE.Vector3();
const _insertionWorld = new THREE.Vector3();

function measureAnchorDistance(
  bones: SkeletonBoneMap,
  originBone: BoneName,
  originOffset: Vec3Tuple,
  insertionBone: BoneName,
  insertionOffset: Vec3Tuple,
): number | null {
  const ob = bones[originBone];
  const ib = bones[insertionBone];
  if (!ob || !ib) return null;

  _originWorld.set(...originOffset).applyMatrix4(ob.matrixWorld);
  _insertionWorld.set(...insertionOffset).applyMatrix4(ib.matrixWorld);
  return _originWorld.distanceTo(_insertionWorld);
}

export function classifyStrain(strain: number): MuscleStretchStatus {
  if (strain >= STRETCH_THRESHOLD) return 'stretched';
  if (strain <= SHORTEN_THRESHOLD) return 'shortened';
  return 'neutral';
}

/**
 * Compute real-time geometric muscle stretch/shortening strain for all 25 canonical muscles
 * from the live world matrices of the 14-bone skeleton.
 */
export function computeMuscleStretches(bones: SkeletonBoneMap): LiveMuscleStretch[] {
  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }

  const results: LiveMuscleStretch[] = [];

  for (const anchor of CALIBRATED_ANCHORS) {
    const lenL = measureAnchorDistance(
      bones,
      anchor.originBoneL,
      anchor.originOffsetL,
      anchor.insertionBoneL,
      anchor.insertionOffsetL,
    );
    const lenR = measureAnchorDistance(
      bones,
      anchor.originBoneR,
      anchor.originOffsetR,
      anchor.insertionBoneR,
      anchor.insertionOffsetR,
    );

    if (lenL === null && lenR === null) {
      results.push({
        muscleId: anchor.muscleId,
        strain: 0,
        status: 'neutral',
        currentLength: anchor.restLength,
        restLength: anchor.restLength,
      });
      continue;
    }

    const strainL = lenL !== null ? (lenL - anchor.restLength) / anchor.restLength : 0;
    const strainR = lenR !== null ? (lenR - anchor.restLength) / anchor.restLength : 0;

    // Pick the side with the stronger deformation so unilateral poses display clearly
    const useLeft = Math.abs(strainL) >= Math.abs(strainR);
    const strain = THREE.MathUtils.clamp(useLeft ? strainL : strainR, -0.55, 0.85);
    const currentLength = useLeft ? (lenL ?? anchor.restLength) : (lenR ?? anchor.restLength);

    results.push({
      muscleId: anchor.muscleId,
      strain,
      status: classifyStrain(strain),
      currentLength,
      restLength: anchor.restLength,
    });
  }

  return results;
}
