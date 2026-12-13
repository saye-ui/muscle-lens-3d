import { Vector3 } from 'three';
import muscleAnchorsRaw from '../data/muscleAnchors.json';
import type {
  LiveMuscleStretch,
  MuscleAnchorDefinition,
  MuscleStretchStatus,
  Side,
  Vec3Tuple,
} from '../types/anatomy';
import { getRestWorldPosition, type BoneName, type SkeletonBoneMap } from './ikController';

export const MUSCLE_ANCHORS = muscleAnchorsRaw as MuscleAnchorDefinition[];
export const STRETCH_THRESHOLD = 0.06;
export const SHORTEN_THRESHOLD = -0.06;

export function classifyStrain(strain: number): MuscleStretchStatus {
  if (strain >= STRETCH_THRESHOLD) return 'stretched';
  if (strain <= SHORTEN_THRESHOLD) return 'shortened';
  return 'neutral';
}

// Local waypoints are mirrored together with both attachments. These are
// geometric guides on this asset, not individually measured fibre lengths.
const guides: Record<string, [BoneName, Vec3Tuple][]> = {
  latissimus_dorsi: [['Spine', [0.125, 0.235, -0.09]]],
  quadriceps: [['LeftUpLeg', [-0.018, -0.421, 0.035]]],
  calves: [['LeftLeg', [-0.005, -0.334, -0.052]]],
};
export function pathLength(points: Vector3[]) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += points[i]!.distanceTo(points[i - 1]!);
  return length;
}

const paths = MUSCLE_ANCHORS.flatMap((def) =>
  (['l', 'r'] as const).map((side) => {
    const mirror = side === 'r' && def.symmetric;
    const point = (name: string, [x, y, z]: Vec3Tuple) => ({
      bone: (mirror ? name.replace(/^Left/, 'Right') : name) as BoneName,
      offset: new Vector3(mirror ? -x : x, y, z),
    });
    const controls = [
      point(def.originBone, def.originOffset),
      ...(guides[def.muscleId] ?? []).map(([bone, offset]) => point(bone, offset)),
      point(def.insertionBone, def.insertionOffset),
    ];
    const restLength = pathLength(controls.map((c) => getRestWorldPosition(c.bone).add(c.offset)));
    return { muscleId: def.muscleId, side, controls, restLength };
  }),
);

function worldPath(bones: SkeletonBoneMap, path: (typeof paths)[number]) {
  if (path.controls.some((c) => !bones[c.bone])) return null;
  return path.controls.map((c) => c.offset.clone().applyMatrix4(bones[c.bone]!.matrixWorld));
}

export function resolveMuscleLineOfPull(
  bones: SkeletonBoneMap,
  muscleId: string,
  sides: Side[] = ['l', 'r'],
) {
  bones.RigRoot?.updateMatrixWorld(true);
  return paths
    .filter((p) => p.muscleId === muscleId && sides.includes(p.side))
    .flatMap((path) => {
      const points = worldPath(bones, path);
      if (!points) return [];
      return [
        {
          muscleId,
          side: path.side,
          points,
          length: pathLength(points),
          originWorld: points[0]!,
          insertionWorld: points.at(-1)!,
        },
      ];
    });
}

export function computeMuscleStretches(bones: SkeletonBoneMap): LiveMuscleStretch[] {
  bones.RigRoot?.updateMatrixWorld(true);
  return paths.flatMap((path) => {
    const points = worldPath(bones, path);
    if (!points) return [];
    const { muscleId, side, restLength } = path;
    const currentLength = pathLength(points);
    const strain = currentLength / restLength - 1;
    return [{ muscleId, side, strain, currentLength, restLength, status: classifyStrain(strain) }];
  });
}
