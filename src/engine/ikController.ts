import geometry from '../data/rigGeometry.json';
import { driveSecondaryJoints, extendSkin } from './functionalRig';
import * as THREE from 'three';
import type {
  BodyPosturePreset,
  FreePoseConfig,
  IkHandleId,
  JointAngleKey,
  JointPoseAngles,
  Vec3Tuple,
} from '../types/anatomy';

const SECONDARY = ['Lumbar','LeftClavicle','RightClavicle','LeftScapula','RightScapula'] as const;

export const BONE_NAMES = [
  ...SECONDARY,
  'RigRoot',
  'Hips',
  'Spine',
  'Neck',
  'LeftArm',
  'LeftForeArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;

export type BoneName = (typeof BONE_NAMES)[number];

export const BONE_PARENTS: Record<BoneName, BoneName | null> = {
  Lumbar: 'Hips',
  LeftClavicle: 'Spine',
  RightClavicle: 'Spine',
  LeftScapula: 'LeftClavicle',
  RightScapula: 'RightClavicle',
  RigRoot: null,
  Hips: 'RigRoot',
  Spine: 'Hips',
  Neck: 'Spine',
  LeftArm: 'Spine',
  LeftForeArm: 'LeftArm',
  RightArm: 'Spine',
  RightForeArm: 'RightArm',
  LeftUpLeg: 'Hips',
  LeftLeg: 'LeftUpLeg',
  LeftFoot: 'LeftLeg',
  RightUpLeg: 'Hips',
  RightLeg: 'RightUpLeg',
  RightFoot: 'RightLeg',
};

/**
 * Imported rest translations and approximate secondary pivots (metres, Y-up).
 * All rest local rotations are exact identity [0, 0, 0, 1].
 */
export const REST_BONE_LOCAL = geometry.rest as Record<BoneName, Vec3Tuple>;

export const LEFT_HAND_LOCAL_OFFSET = geometry.leftPalm as Vec3Tuple;
export const RIGHT_HAND_LOCAL_OFFSET: Vec3Tuple = [-LEFT_HAND_LOCAL_OFFSET[0], LEFT_HAND_LOCAL_OFFSET[1], LEFT_HAND_LOCAL_OFFSET[2]];
export const FOOT_SOLE_HEIGHT = geometry.soleHeight;

/** Anatomical degree ROM limits for every fine-tunable joint DOF. */
export const JOINT_DEG_LIMITS: Record<JointAngleKey, readonly [number, number]> = {
  rootPitchDeg: [-95, 95],
  rootYawDeg: [-180, 180],
  rootRollDeg: [-95, 95],

  hipsPitchDeg: [-30, 85],
  hipsYawDeg: [-45, 45],
  hipsRollDeg: [-25, 25],

  spinePitchDeg: [-22, 30],
  spineYawDeg: [-45, 45],
  spineRollDeg: [-28, 28],

  neckPitchDeg: [-40, 45],
  neckYawDeg: [-55, 55],
  neckRollDeg: [-30, 30],

  leftArmPitchDeg: [-130, 48],
  leftArmYawDeg: [-70, 70],
  leftArmAbdDeg: [-22, 130],
  leftElbowFlexDeg: [0, 140],

  rightArmPitchDeg: [-130, 48],
  rightArmYawDeg: [-70, 70],
  rightArmAbdDeg: [-22, 130],
  rightElbowFlexDeg: [0, 140],

  leftHipFlexDeg: [-35, 125],
  leftHipYawDeg: [-35, 35],
  leftHipAbdDeg: [-18, 50],
  leftKneeFlexDeg: [0, 138],
  leftAnkleDeg: [-38, 55],

  rightHipFlexDeg: [-35, 125],
  rightHipYawDeg: [-35, 35],
  rightHipAbdDeg: [-18, 50],
  rightKneeFlexDeg: [0, 138],
  rightAnkleDeg: [-38, 55],
};

export const ROM_LIMITS = {
  hipsPosX: [-0.55, 0.55] as const,
  hipsPosY: [0.1, 1.25] as const,
  hipsPosZ: [-0.55, 0.55] as const,
  rootPosY: [-0.15, 0.85] as const,
  // Radian bounds for direct bone clamping
  shoulderX: [THREE.MathUtils.degToRad(-130), THREE.MathUtils.degToRad(48)] as const,
  shoulderY: [THREE.MathUtils.degToRad(-70), THREE.MathUtils.degToRad(70)] as const,
  shoulderAbd: [THREE.MathUtils.degToRad(-22), THREE.MathUtils.degToRad(130)] as const,
  elbowX: [THREE.MathUtils.degToRad(-140), 0] as const,
  hipX: [THREE.MathUtils.degToRad(-125), THREE.MathUtils.degToRad(35)] as const,
  hipY: [THREE.MathUtils.degToRad(-35), THREE.MathUtils.degToRad(35)] as const,
  hipAbd: [THREE.MathUtils.degToRad(-18), THREE.MathUtils.degToRad(50)] as const,
  kneeX: [0, THREE.MathUtils.degToRad(138)] as const,
  ankleX: [THREE.MathUtils.degToRad(-38), THREE.MathUtils.degToRad(55)] as const,
};

export type SkeletonBoneMap = Partial<Record<BoneName, THREE.Object3D>>;

export function indexSkeletonBones(root: THREE.Object3D): SkeletonBoneMap {
  const map: SkeletonBoneMap = {};
  const wanted = new Set<string>(BONE_NAMES);
  root.traverse((obj) => {
    if (wanted.has(obj.name) && !map[obj.name as BoneName]) {
      map[obj.name as BoneName] = obj;
    }
  });
  return map;
}

export function installSecondaryJoints(root: THREE.Object3D) {
  const map = indexSkeletonBones(root);
  // Bounds and pivots are calibrated to the current Y-up asset only.
  const cage = root.getObjectByName('bone_spine_ribcage');
  if (!(cage instanceof THREE.SkinnedMesh) || cage.geometry.getAttribute('position')?.count !== 7927) return;
  if (!map.LeftArm || !map.RightArm || Math.abs(map.LeftArm.position.x - REST_BONE_LOCAL.LeftArm[0]) > 0.001) return;
  if (map.Spine && map.Hips && !SECONDARY.some(name => map[name])) {
    const joints = SECONDARY.map(name => {
      const joint = new THREE.Bone();
      joint.name = name;
      joint.position.set(...REST_BONE_LOCAL[name]);
      map[BONE_PARENTS[name]!]!.add(joint);
      map[name] = joint;
      return joint;
    });
    extendSkin(root, joints);
  }
}

export function createVirtualSkeleton(): { root: THREE.Group; bones: SkeletonBoneMap } {
  const root = new THREE.Group();
  root.name = 'MuscleLensArmature';
  const bones: SkeletonBoneMap = {};

  for (const name of BONE_NAMES) {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.set(...REST_BONE_LOCAL[name]);
    node.quaternion.identity();
    bones[name] = node;
  }

  for (const name of BONE_NAMES) {
    const parentName = BONE_PARENTS[name];
    const node = bones[name]!;
    if (parentName && bones[parentName]) {
      bones[parentName]!.add(node);
    } else {
      root.add(node);
    }
  }

  root.updateMatrixWorld(true);
  return { root, bones };
}

export function getRestWorldPosition(boneName: BoneName): THREE.Vector3 {
  const acc = new THREE.Vector3();
  let cur: BoneName | null = boneName;
  while (cur) {
    const [x, y, z] = REST_BONE_LOCAL[cur];
    acc.x += x;
    acc.y += y;
    acc.z += z;
    cur = BONE_PARENTS[cur];
  }
  return acc;
}

export function createNeutralJointPose(): JointPoseAngles {
  return {
    rootPos: [0, 0, 0],
    rootPitchDeg: 0,
    rootYawDeg: 0,
    rootRollDeg: 0,

    hipsPos: [0, 0.96, 0],
    hipsPitchDeg: 0,
    hipsYawDeg: 0,
    hipsRollDeg: 0,

    spinePitchDeg: 0,
    spineYawDeg: 0,
    spineRollDeg: 0,

    neckPitchDeg: 0,
    neckYawDeg: 0,
    neckRollDeg: 0,

    leftArmPitchDeg: 0,
    leftArmYawDeg: 0,
    leftArmAbdDeg: 0,
    leftElbowFlexDeg: 0,

    rightArmPitchDeg: 0,
    rightArmYawDeg: 0,
    rightArmAbdDeg: 0,
    rightElbowFlexDeg: 0,

    leftHipFlexDeg: 0,
    leftHipYawDeg: 0,
    leftHipAbdDeg: 0,
    leftKneeFlexDeg: 0,
    leftAnkleDeg: 0,

    rightHipFlexDeg: 0,
    rightHipYawDeg: 0,
    rightHipAbdDeg: 0,
    rightKneeFlexDeg: 0,
    rightAnkleDeg: 0,
  };
}

export function clampJointPose(pose: JointPoseAngles): JointPoseAngles {
  const next: JointPoseAngles = {
    ...pose,
    rootPos: [
      THREE.MathUtils.clamp(pose.rootPos[0], -0.8, 0.8),
      THREE.MathUtils.clamp(pose.rootPos[1], ROM_LIMITS.rootPosY[0], ROM_LIMITS.rootPosY[1]),
      THREE.MathUtils.clamp(pose.rootPos[2], -0.8, 0.8),
    ],
    hipsPos: [
      THREE.MathUtils.clamp(pose.hipsPos[0], ROM_LIMITS.hipsPosX[0], ROM_LIMITS.hipsPosX[1]),
      THREE.MathUtils.clamp(pose.hipsPos[1], ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
      THREE.MathUtils.clamp(pose.hipsPos[2], ROM_LIMITS.hipsPosZ[0], ROM_LIMITS.hipsPosZ[1]),
    ],
  };

  for (const key of Object.keys(JOINT_DEG_LIMITS) as JointAngleKey[]) {
    const [min, max] = JOINT_DEG_LIMITS[key];
    next[key] = THREE.MathUtils.clamp(pose[key], min, max);
  }
  return next;
}

export function createRestFreePose(): FreePoseConfig {
  return {
    jointPose: createNeutralJointPose(),
    externalForceN: 50,
    mirrorMode: true,
    pinFeet: true,
    showMidLimbHandles: true,
    loadPoint: 'both_hands',
    forceDirection: [0, -1, 0],
  };
}

export function getHandWorldPosition(bones: SkeletonBoneMap, side: 'left' | 'right'): THREE.Vector3 {
  const fore = bones[side === 'left' ? 'LeftForeArm' : 'RightForeArm'];
  const offset = side === 'left' ? LEFT_HAND_LOCAL_OFFSET : RIGHT_HAND_LOCAL_OFFSET;
  const out = new THREE.Vector3(...offset);
  if (fore) {
    fore.updateWorldMatrix(true, false);
    fore.localToWorld(out);
  } else {
    out.add(getRestWorldPosition(side === 'left' ? 'LeftForeArm' : 'RightForeArm'));
  }
  return out;
}

export function getBoneWorldPosition(bones: SkeletonBoneMap, boneName: BoneName): THREE.Vector3 {
  const bone = bones[boneName];
  const out = new THREE.Vector3();
  if (bone) {
    bone.updateWorldMatrix(true, false);
    bone.getWorldPosition(out);
  } else {
    out.copy(getRestWorldPosition(boneName));
  }
  return out;
}

export function getChestHandleWorldPosition(bones: SkeletonBoneMap): THREE.Vector3 {
  const spine = bones.Spine;
  const out = new THREE.Vector3(0, 0.36, 0.08);
  if (spine) {
    spine.updateWorldMatrix(true, false);
    spine.localToWorld(out);
  } else {
    out.add(getRestWorldPosition('Spine'));
  }
  return out;
}

export function readAllHandleWorldPositions(
  bones: SkeletonBoneMap,
): Record<IkHandleId, Vec3Tuple> {
  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }
  const lh = getHandWorldPosition(bones, 'left');
  const rh = getHandWorldPosition(bones, 'right');
  const lf = getBoneWorldPosition(bones, 'LeftFoot');
  const rf = getBoneWorldPosition(bones, 'RightFoot');
  const hips = getBoneWorldPosition(bones, 'Hips');
  const chest = getChestHandleWorldPosition(bones);
  const le = getBoneWorldPosition(bones, 'LeftForeArm');
  const re = getBoneWorldPosition(bones, 'RightForeArm');
  const lk = getBoneWorldPosition(bones, 'LeftLeg');
  const rk = getBoneWorldPosition(bones, 'RightLeg');

  return {
    leftHand: [lh.x, lh.y, lh.z],
    rightHand: [rh.x, rh.y, rh.z],
    leftFoot: [lf.x, lf.y, lf.z],
    rightFoot: [rf.x, rf.y, rf.z],
    hips: [hips.x, hips.y, hips.z],
    chest: [chest.x, chest.y, chest.z],
    leftElbow: [le.x, le.y, le.z],
    rightElbow: [re.x, re.y, re.z],
    leftKnee: [lk.x, lk.y, lk.z],
    rightKnee: [rk.x, rk.y, rk.z],
  };
}

/**
 * Apply a canonical JointPoseAngles structure directly to all 14 skeleton bones
 * and return the exact achieved world positions of all 10 interactive 3D handles.
 */
export function applyJointPoseToSkeleton(
  bones: SkeletonBoneMap,
  rawPose: JointPoseAngles,
): Record<IkHandleId, Vec3Tuple> {
  const p = clampJointPose(rawPose);
  const d2r = THREE.MathUtils.degToRad;

  if (bones.RigRoot) {
    bones.RigRoot.position.set(...p.rootPos);
    bones.RigRoot.quaternion.setFromEuler(
      new THREE.Euler(d2r(p.rootPitchDeg), d2r(p.rootYawDeg), d2r(p.rootRollDeg), 'XYZ'),
    );
  }

  if (bones.Hips) {
    bones.Hips.position.set(...p.hipsPos);
    bones.Hips.quaternion.setFromEuler(
      new THREE.Euler(d2r(p.hipsPitchDeg), d2r(p.hipsYawDeg), d2r(p.hipsRollDeg), 'XYZ'),
    );
  }

  if (bones.Spine) {
    bones.Spine.position.set(...REST_BONE_LOCAL.Spine);
    bones.Spine.quaternion.setFromEuler(
      new THREE.Euler(d2r(p.spinePitchDeg), d2r(p.spineYawDeg), d2r(p.spineRollDeg), 'XYZ'),
    );
  }

  if (bones.Neck) {
    bones.Neck.position.set(...REST_BONE_LOCAL.Neck);
    bones.Neck.quaternion.setFromEuler(
      new THREE.Euler(d2r(p.neckPitchDeg), d2r(p.neckYawDeg), d2r(p.neckRollDeg), 'XYZ'),
    );
  }

  // Arms: Left abd = +Z, Right abd = -Z; Left/Right yaw mirrored so +yaw = external rot for both
  if (bones.LeftArm) {
    bones.LeftArm.position.set(...REST_BONE_LOCAL.LeftArm);
    bones.LeftArm.quaternion.setFromEuler(
      new THREE.Euler(d2r(p.leftArmPitchDeg), d2r(p.leftArmYawDeg), d2r(p.leftArmAbdDeg), 'XYZ'),
    );
  }
  if (bones.LeftForeArm) {
    bones.LeftForeArm.position.set(...REST_BONE_LOCAL.LeftForeArm);
    bones.LeftForeArm.quaternion.setFromEuler(new THREE.Euler(-d2r(p.leftElbowFlexDeg), 0, 0, 'XYZ'));
  }

  if (bones.RightArm) {
    bones.RightArm.position.set(...REST_BONE_LOCAL.RightArm);
    bones.RightArm.quaternion.setFromEuler(
      new THREE.Euler(
        d2r(p.rightArmPitchDeg),
        -d2r(p.rightArmYawDeg),
        -d2r(p.rightArmAbdDeg),
        'XYZ',
      ),
    );
  }
  if (bones.RightForeArm) {
    bones.RightForeArm.position.set(...REST_BONE_LOCAL.RightForeArm);
    bones.RightForeArm.quaternion.setFromEuler(
      new THREE.Euler(-d2r(p.rightElbowFlexDeg), 0, 0, 'XYZ'),
    );
  }

  // Legs: HipFlex (+ = forward) maps to -X; KneeFlex (+ = bent) maps to +X; Abd (+ = outward) maps to +Z(L) / -Z(R)
  if (bones.LeftUpLeg) {
    bones.LeftUpLeg.position.set(...REST_BONE_LOCAL.LeftUpLeg);
    bones.LeftUpLeg.quaternion.setFromEuler(
      new THREE.Euler(-d2r(p.leftHipFlexDeg), d2r(p.leftHipYawDeg), d2r(p.leftHipAbdDeg), 'XYZ'),
    );
  }
  if (bones.LeftLeg) {
    bones.LeftLeg.position.set(...REST_BONE_LOCAL.LeftLeg);
    bones.LeftLeg.quaternion.setFromEuler(new THREE.Euler(d2r(p.leftKneeFlexDeg), 0, 0, 'XYZ'));
  }
  if (bones.LeftFoot) {
    bones.LeftFoot.position.set(...REST_BONE_LOCAL.LeftFoot);
    bones.LeftFoot.quaternion.setFromEuler(new THREE.Euler(d2r(p.leftAnkleDeg), 0, 0, 'XYZ'));
  }

  if (bones.RightUpLeg) {
    bones.RightUpLeg.position.set(...REST_BONE_LOCAL.RightUpLeg);
    bones.RightUpLeg.quaternion.setFromEuler(
      new THREE.Euler(
        -d2r(p.rightHipFlexDeg),
        -d2r(p.rightHipYawDeg),
        -d2r(p.rightHipAbdDeg),
        'XYZ',
      ),
    );
  }
  if (bones.RightLeg) {
    bones.RightLeg.position.set(...REST_BONE_LOCAL.RightLeg);
    bones.RightLeg.quaternion.setFromEuler(new THREE.Euler(d2r(p.rightKneeFlexDeg), 0, 0, 'XYZ'));
  }
  if (bones.RightFoot) {
    bones.RightFoot.position.set(...REST_BONE_LOCAL.RightFoot);
    bones.RightFoot.quaternion.setFromEuler(new THREE.Euler(d2r(p.rightAnkleDeg), 0, 0, 'XYZ'));
  }

  driveSecondaryJoints(bones);
  return readAllHandleWorldPositions(bones);
}

/**
 * Compute lowest anatomical point across body landmarks and shift rootPos.y so the
 * model rests cleanly on the studio floor (Y = 0) regardless of standing, seated, prone, supine, or side-lying!
 */
export function groundJointPoseToFloor(
  bones: SkeletonBoneMap,
  pose: JointPoseAngles,
): JointPoseAngles {
  const workPose: JointPoseAngles = {
    ...pose,
    rootPos: [pose.rootPos[0], 0, pose.rootPos[2]],
  };
  applyJointPoseToSkeleton(bones, workPose);

  const probes: Array<{ pos: THREE.Vector3; clearance: number }> = [
    { pos: getBoneWorldPosition(bones, 'LeftFoot'), clearance: FOOT_SOLE_HEIGHT },
    { pos: getBoneWorldPosition(bones, 'RightFoot'), clearance: FOOT_SOLE_HEIGHT },
    { pos: getBoneWorldPosition(bones, 'LeftLeg'), clearance: 0.065 },
    { pos: getBoneWorldPosition(bones, 'RightLeg'), clearance: 0.065 },
    { pos: getBoneWorldPosition(bones, 'Hips'), clearance: 0.13 },
    { pos: getBoneWorldPosition(bones, 'Spine'), clearance: 0.14 },
    { pos: getBoneWorldPosition(bones, 'LeftArm'), clearance: 0.11 },
    { pos: getBoneWorldPosition(bones, 'RightArm'), clearance: 0.11 },
    { pos: getBoneWorldPosition(bones, 'LeftForeArm'), clearance: 0.055 },
    { pos: getBoneWorldPosition(bones, 'RightForeArm'), clearance: 0.055 },
    { pos: getHandWorldPosition(bones, 'left'), clearance: 0.045 },
    { pos: getHandWorldPosition(bones, 'right'), clearance: 0.045 },
    { pos: getBoneWorldPosition(bones, 'Neck'), clearance: 0.11 },
  ];

  let minY = Infinity;
  for (const probe of probes) {
    const bottomY = probe.pos.y - probe.clearance;
    if (bottomY < minY) minY = bottomY;
  }

  const shiftY = Number.isFinite(minY) ? -minY : 0;
  return clampJointPose({
    ...workPose,
    rootPos: [workPose.rootPos[0], shiftY, workPose.rootPos[2]],
  });
}

/**
 * Snapshot ALL 14 bones from ANY live preset animation (including supine Bench Press,
 * prone Plank, Dip, Squat, Deadlift) into a lossless JointPoseAngles FreePoseConfig!
 */
export function captureFreePoseFromSkeleton(
  bones: SkeletonBoneMap,
  prevConfig?: Partial<FreePoseConfig>,
): FreePoseConfig {
  const base = createRestFreePose();
  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }

  const r2d = THREE.MathUtils.radToDeg;
  const readEuler = (name: BoneName): THREE.Euler => {
    const b = bones[name];
    return b ? new THREE.Euler().setFromQuaternion(b.quaternion, 'XYZ') : new THREE.Euler();
  };

  const rigE = readEuler('RigRoot');
  const hipsE = readEuler('Hips');
  const spineE = readEuler('Spine');
  const neckE = readEuler('Neck');
  const lArmE = readEuler('LeftArm');
  const lForeE = readEuler('LeftForeArm');
  const rArmE = readEuler('RightArm');
  const rForeE = readEuler('RightForeArm');
  const lHipE = readEuler('LeftUpLeg');
  const lKneeE = readEuler('LeftLeg');
  const lFootE = readEuler('LeftFoot');
  const rHipE = readEuler('RightUpLeg');
  const rKneeE = readEuler('RightLeg');
  const rFootE = readEuler('RightFoot');

  const rigPos = bones.RigRoot?.position ?? new THREE.Vector3(0, 0, 0);
  const hipsPos = bones.Hips?.position ?? new THREE.Vector3(0, 0.96, 0);

  const captured = clampJointPose({
    rootPos: [rigPos.x, rigPos.y, rigPos.z],
    rootPitchDeg: Math.round(r2d(rigE.x)),
    rootYawDeg: Math.round(r2d(rigE.y)),
    rootRollDeg: Math.round(r2d(rigE.z)),

    hipsPos: [hipsPos.x, hipsPos.y, hipsPos.z],
    hipsPitchDeg: Math.round(r2d(hipsE.x)),
    hipsYawDeg: Math.round(r2d(hipsE.y)),
    hipsRollDeg: Math.round(r2d(hipsE.z)),

    spinePitchDeg: Math.round(r2d(spineE.x)),
    spineYawDeg: Math.round(r2d(spineE.y)),
    spineRollDeg: Math.round(r2d(spineE.z)),

    neckPitchDeg: Math.round(r2d(neckE.x)),
    neckYawDeg: Math.round(r2d(neckE.y)),
    neckRollDeg: Math.round(r2d(neckE.z)),

    leftArmPitchDeg: Math.round(r2d(lArmE.x)),
    leftArmYawDeg: Math.round(r2d(lArmE.y)),
    leftArmAbdDeg: Math.round(r2d(lArmE.z)),
    leftElbowFlexDeg: Math.round(r2d(-lForeE.x)),

    rightArmPitchDeg: Math.round(r2d(rArmE.x)),
    rightArmYawDeg: Math.round(r2d(-rArmE.y)),
    rightArmAbdDeg: Math.round(r2d(-rArmE.z)),
    rightElbowFlexDeg: Math.round(r2d(-rForeE.x)),

    leftHipFlexDeg: Math.round(r2d(-lHipE.x)),
    leftHipYawDeg: Math.round(r2d(lHipE.y)),
    leftHipAbdDeg: Math.round(r2d(lHipE.z)),
    leftKneeFlexDeg: Math.round(r2d(lKneeE.x)),
    leftAnkleDeg: Math.round(r2d(lFootE.x)),

    rightHipFlexDeg: Math.round(r2d(-rHipE.x)),
    rightHipYawDeg: Math.round(r2d(-rHipE.y)),
    rightHipAbdDeg: Math.round(r2d(-rHipE.z)),
    rightKneeFlexDeg: Math.round(r2d(rKneeE.x)),
    rightAnkleDeg: Math.round(r2d(rFootE.x)),
  });

  const isHorizontal = Math.abs(captured.rootPitchDeg) > 35 || Math.abs(captured.rootRollDeg) > 35;

  return {
    jointPose: captured,
    externalForceN: prevConfig?.externalForceN ?? base.externalForceN,
    mirrorMode: prevConfig?.mirrorMode ?? base.mirrorMode,
    pinFeet: isHorizontal ? false : (prevConfig?.pinFeet ?? base.pinFeet),
    showMidLimbHandles: prevConfig?.showMidLimbHandles ?? base.showMidLimbHandles,
    loadPoint: prevConfig?.loadPoint ?? base.loadPoint,
    forceDirection: prevConfig?.forceDirection ?? base.forceDirection,
  };
}

/**
 * Create rich full-body posture presets: standing, seated (蹲坐), deep squat, supine (仰躺),
 * prone (趴下), and side-lying (侧卧), all automatically grounded to Y = 0!
 */
export function createBodyPosturePreset(posture: BodyPosturePreset): Partial<FreePoseConfig> {
  const { bones } = createVirtualSkeleton();
  const neutral = createNeutralJointPose();

  if (posture === 'standing') {
    return {
      jointPose: neutral,
      pinFeet: true,
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
    };
  }

  if (posture === 'seated') {
    // Seated posture (坐姿/半蹲坐 — ideal for seated shoulder press, leg extension, seated row)
    const seated: JointPoseAngles = {
      ...neutral,
      hipsPos: [0, 0.54, -0.18],
      hipsPitchDeg: 6,
      spinePitchDeg: 0,
      leftHipFlexDeg: 92,
      rightHipFlexDeg: 92,
      leftHipAbdDeg: 8,
      rightHipAbdDeg: 8,
      leftKneeFlexDeg: 86,
      rightKneeFlexDeg: 86,
      leftAnkleDeg: -2,
      rightAnkleDeg: -2,
      leftArmPitchDeg: -15,
      rightArmPitchDeg: -15,
      leftArmAbdDeg: 10,
      rightArmAbdDeg: 10,
      leftElbowFlexDeg: 85,
      rightElbowFlexDeg: 85,
    };
    return {
      jointPose: groundJointPoseToFloor(bones, seated),
      pinFeet: true,
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
    };
  }

  if (posture === 'squat') {
    // Deep squat (全蹲/亚洲蹲)
    const squat: JointPoseAngles = {
      ...neutral,
      hipsPos: [0, 0.48, -0.22],
      hipsPitchDeg: 28,
      spinePitchDeg: 4,
      neckPitchDeg: -14,
      leftHipFlexDeg: 112,
      rightHipFlexDeg: 112,
      leftHipAbdDeg: 14,
      rightHipAbdDeg: 14,
      leftKneeFlexDeg: 118,
      rightKneeFlexDeg: 118,
      leftAnkleDeg: -32,
      rightAnkleDeg: -32,
      leftArmPitchDeg: -65,
      rightArmPitchDeg: -65,
      leftArmAbdDeg: 14,
      rightArmAbdDeg: 14,
      leftElbowFlexDeg: 35,
      rightElbowFlexDeg: 35,
    };
    return {
      jointPose: groundJointPoseToFloor(bones, squat),
      pinFeet: true,
      loadPoint: 'shoulders',
      forceDirection: [0, -1, 0],
    };
  }

  if (posture === 'supine') {
    // Supine lying on back (仰躺 — bench press / floor press / glute bridge / sit-up)
    const supine: JointPoseAngles = {
      ...neutral,
      rootPitchDeg: -90,
      hipsPos: [0, 0.0, 0],
      leftHipFlexDeg: 42,
      rightHipFlexDeg: 42,
      leftHipAbdDeg: 8,
      rightHipAbdDeg: 8,
      leftKneeFlexDeg: 78,
      rightKneeFlexDeg: 78,
      leftAnkleDeg: 15,
      rightAnkleDeg: 15,
      leftArmPitchDeg: -82,
      rightArmPitchDeg: -82,
      leftArmAbdDeg: 36,
      rightArmAbdDeg: 36,
      leftElbowFlexDeg: 58,
      rightElbowFlexDeg: 58,
    };
    return {
      jointPose: groundJointPoseToFloor(bones, supine),
      pinFeet: false,
      loadPoint: 'both_hands',
      forceDirection: [0, -1, 0],
    };
  }

  if (posture === 'prone') {
    // Prone plank / push-up readiness (趴下 — forearm plank / push-up / superman)
    const prone: JointPoseAngles = {
      ...neutral,
      rootPitchDeg: 82,
      hipsPos: [0, 0.0, 0],
      spinePitchDeg: 2,
      neckPitchDeg: -16,
      leftArmPitchDeg: -82,
      rightArmPitchDeg: -82,
      leftArmAbdDeg: 10,
      rightArmAbdDeg: 10,
      leftElbowFlexDeg: 86,
      rightElbowFlexDeg: 86,
      leftAnkleDeg: 48,
      rightAnkleDeg: 48,
    };
    return {
      jointPose: groundJointPoseToFloor(bones, prone),
      pinFeet: false,
      loadPoint: 'pelvis',
      forceDirection: [0, -1, 0],
    };
  }

  // Side-lying (侧卧 — side plank / lateral hip abduction)
  const sideLying: JointPoseAngles = {
    ...neutral,
    rootRollDeg: -84,
    hipsPos: [0, 0.0, 0],
    leftArmAbdDeg: 12,
    leftElbowFlexDeg: 15,
    rightArmAbdDeg: 84,
    rightArmPitchDeg: -10,
    rightElbowFlexDeg: 86,
    leftHipAbdDeg: 16,
    rightHipAbdDeg: 4,
  };
  return {
    jointPose: groundJointPoseToFloor(bones, sideLying),
    pinFeet: false,
    loadPoint: 'pelvis',
    forceDirection: [0, -1, 0],
  };
}

/**
 * Analytical 2-bone IK solver operating in parent local space, returning solved ROM-clamped
 * upper Euler (XYZ) and lower single-axis hinge angle (radians).
 */
function solveTwoBoneLimbEuler(params: {
  upperBone: THREE.Object3D;
  parentBone: THREE.Object3D;
  targetWorld: THREE.Vector3;
  lowerRestLocal: Vec3Tuple;
  effectorLocalOffset: Vec3Tuple;
  poleDirLocal: THREE.Vector3;
  hingeSign: -1 | 1;
  clampUpperEuler: (e: THREE.Euler) => void;
  clampHingeAngle: (angle: number) => number;
}): { upperEuler: THREE.Euler; hingeAngle: number } {
  const {
    upperBone,
    parentBone,
    targetWorld,
    lowerRestLocal,
    effectorLocalOffset,
    poleDirLocal,
    hingeSign,
    clampUpperEuler,
    clampHingeAngle,
  } = params;

  parentBone.updateWorldMatrix(true, false);
  const invParent = parentBone.matrixWorld.clone().invert();
  const targetInParent = targetWorld.clone().applyMatrix4(invParent);
  const rootPos = upperBone.position.clone();

  const uRest = new THREE.Vector3(...lowerRestLocal);
  const lRest = new THREE.Vector3(...effectorLocalOffset);
  const L1 = uRest.length();
  const L2 = lRest.length();

  const toTarget = targetInParent.clone().sub(rootPos);
  const rawDist = toTarget.length();
  const minDist = Math.max(0.08, Math.abs(L1 - L2) + 0.04);
  const maxDist = L1 + L2 - 0.003;
  const dist = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  const dir = rawDist > 1e-5 ? toTarget.clone().divideScalar(rawDist) : new THREE.Vector3(0, -1, 0);

  const cosAngleAtRoot = THREE.MathUtils.clamp(
    (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
    -1,
    1,
  );
  const alpha = Math.acos(cosAngleAtRoot);

  const cosAngleAtMid = THREE.MathUtils.clamp(
    (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2),
    -1,
    1,
  );
  const interiorBend = Math.PI - Math.acos(cosAngleAtMid);
  const hingeAngle = clampHingeAngle(hingeSign * interiorBend);

  const poleProj = poleDirLocal.clone().addScaledVector(dir, -poleDirLocal.dot(dir));
  if (poleProj.lengthSq() < 1e-5) {
    poleProj.set(0, 0, hingeSign > 0 ? 1 : -1);
    poleProj.addScaledVector(dir, -poleProj.dot(dir));
  }
  poleProj.normalize();

  const upperDir = dir
    .clone()
    .multiplyScalar(Math.cos(alpha))
    .addScaledVector(poleProj, Math.sin(alpha))
    .normalize();

  const uRestDir = uRest.clone().normalize();
  const qAlign = new THREE.Quaternion().setFromUnitVectors(uRestDir, upperDir);

  const desiredLowerBendDir = dir.clone().addScaledVector(upperDir, -dir.dot(upperDir));
  let qFinal = qAlign.clone();

  if (desiredLowerBendDir.lengthSq() > 1e-6 && Math.abs(hingeAngle) > 0.02) {
    desiredLowerBendDir.normalize();
    const qHinge = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), hingeAngle);
    const lAfterHinge = lRest.clone().applyQuaternion(qHinge).applyQuaternion(qAlign);
    const currentLowerBendDir = lAfterHinge
      .clone()
      .addScaledVector(upperDir, -lAfterHinge.dot(upperDir));

    if (currentLowerBendDir.lengthSq() > 1e-6) {
      currentLowerBendDir.normalize();
      const cross = new THREE.Vector3().crossVectors(currentLowerBendDir, desiredLowerBendDir);
      const twistAngle = Math.atan2(
        cross.dot(upperDir),
        currentLowerBendDir.dot(desiredLowerBendDir),
      );
      const qTwist = new THREE.Quaternion().setFromAxisAngle(upperDir, twistAngle);
      qFinal = qTwist.multiply(qAlign);
    }
  }

  const euler = new THREE.Euler().setFromQuaternion(qFinal, 'XYZ');
  clampUpperEuler(euler);
  return { upperEuler: euler, hingeAngle };
}

/**
 * Interactive 3D Handle Drag -> JointPoseAngles Writeback!
 * Works in ANY body posture (standing, seated, squat, supine, prone, side-lying) and keeps
 * 3D dragging 100% synchronized with all fine FK joint sliders!
 */
export function solveHandleDragIntoJointPose(
  bones: SkeletonBoneMap,
  currentPose: JointPoseAngles,
  handleId: IkHandleId,
  targetWorldTuple: Vec3Tuple,
  mirrorMode: boolean,
  pinFeet: boolean,
): { jointPose: JointPoseAngles; pinFeet: boolean } {
  const next: JointPoseAngles = {
    ...currentPose,
    rootPos: [...currentPose.rootPos] as Vec3Tuple,
    hipsPos: [...currentPose.hipsPos] as Vec3Tuple,
  };
  let nextPinFeet = pinFeet;

  // Apply current pose so parent world matrices are exact
  applyJointPoseToSkeleton(bones, next);

  const r2d = THREE.MathUtils.radToDeg;
  const targetWorld = new THREE.Vector3(...targetWorldTuple);

  const solveSingleArm = (
    side: 'left' | 'right',
    handTargetWorld: THREE.Vector3,
    customPoleLocal?: THREE.Vector3,
  ) => {
    const isLeft = side === 'left';
    const s = isLeft ? 1 : -1;
    const upper = bones[isLeft ? 'LeftArm' : 'RightArm'];
    const spine = bones.Spine;
    if (!upper || !spine) return;

    const pole = customPoleLocal ?? new THREE.Vector3(0.45 * s, -0.25, -0.86).normalize();
    const { upperEuler, hingeAngle } = solveTwoBoneLimbEuler({
      upperBone: upper,
      parentBone: spine,
      targetWorld: handTargetWorld,
      lowerRestLocal: REST_BONE_LOCAL[isLeft ? 'LeftForeArm' : 'RightForeArm'],
      effectorLocalOffset: isLeft ? LEFT_HAND_LOCAL_OFFSET : RIGHT_HAND_LOCAL_OFFSET,
      poleDirLocal: pole,
      hingeSign: -1,
      clampUpperEuler: (e) => {
        e.x = THREE.MathUtils.clamp(e.x, ROM_LIMITS.shoulderX[0], ROM_LIMITS.shoulderX[1]);
        e.y = THREE.MathUtils.clamp(e.y, ROM_LIMITS.shoulderY[0], ROM_LIMITS.shoulderY[1]);
        const abd = e.z * s;
        e.z = THREE.MathUtils.clamp(abd, ROM_LIMITS.shoulderAbd[0], ROM_LIMITS.shoulderAbd[1]) * s;
      },
      clampHingeAngle: (a) => THREE.MathUtils.clamp(a, ROM_LIMITS.elbowX[0], ROM_LIMITS.elbowX[1]),
    });

    if (isLeft) {
      next.leftArmPitchDeg = r2d(upperEuler.x);
      next.leftArmYawDeg = r2d(upperEuler.y);
      next.leftArmAbdDeg = r2d(upperEuler.z);
      next.leftElbowFlexDeg = r2d(-hingeAngle);
    } else {
      next.rightArmPitchDeg = r2d(upperEuler.x);
      next.rightArmYawDeg = r2d(-upperEuler.y);
      next.rightArmAbdDeg = r2d(-upperEuler.z);
      next.rightElbowFlexDeg = r2d(-hingeAngle);
    }
  };

  const solveSingleLeg = (
    side: 'left' | 'right',
    footTargetWorld: THREE.Vector3,
    keepFlatAnkle: boolean,
    customPoleLocal?: THREE.Vector3,
  ) => {
    const isLeft = side === 'left';
    const s = isLeft ? 1 : -1;
    const upper = bones[isLeft ? 'LeftUpLeg' : 'RightUpLeg'];
    const hips = bones.Hips;
    if (!upper || !hips) return;

    const pole = customPoleLocal ?? new THREE.Vector3(0.14 * s, 0.05, 0.99).normalize();
    const { upperEuler, hingeAngle } = solveTwoBoneLimbEuler({
      upperBone: upper,
      parentBone: hips,
      targetWorld: footTargetWorld,
      lowerRestLocal: REST_BONE_LOCAL[isLeft ? 'LeftLeg' : 'RightLeg'],
      effectorLocalOffset: REST_BONE_LOCAL[isLeft ? 'LeftFoot' : 'RightFoot'],
      poleDirLocal: pole,
      hingeSign: 1,
      clampUpperEuler: (e) => {
        e.x = THREE.MathUtils.clamp(e.x, ROM_LIMITS.hipX[0], ROM_LIMITS.hipX[1]);
        e.y = THREE.MathUtils.clamp(e.y, ROM_LIMITS.hipY[0], ROM_LIMITS.hipY[1]);
        const abd = e.z * s;
        e.z = THREE.MathUtils.clamp(abd, ROM_LIMITS.hipAbd[0], ROM_LIMITS.hipAbd[1]) * s;
      },
      clampHingeAngle: (a) => THREE.MathUtils.clamp(a, ROM_LIMITS.kneeX[0], ROM_LIMITS.kneeX[1]),
    });

    const hipFlexDeg = r2d(-upperEuler.x);
    const kneeFlexDeg = r2d(hingeAngle);
    const ankleDeg = keepFlatAnkle
      ? THREE.MathUtils.clamp(
          -(next.hipsPitchDeg - hipFlexDeg + kneeFlexDeg),
          JOINT_DEG_LIMITS.leftAnkleDeg[0],
          JOINT_DEG_LIMITS.leftAnkleDeg[1],
        )
      : isLeft
        ? next.leftAnkleDeg
        : next.rightAnkleDeg;

    if (isLeft) {
      next.leftHipFlexDeg = hipFlexDeg;
      next.leftHipYawDeg = r2d(upperEuler.y);
      next.leftHipAbdDeg = r2d(upperEuler.z);
      next.leftKneeFlexDeg = kneeFlexDeg;
      next.leftAnkleDeg = ankleDeg;
    } else {
      next.rightHipFlexDeg = hipFlexDeg;
      next.rightHipYawDeg = r2d(-upperEuler.y);
      next.rightHipAbdDeg = r2d(-upperEuler.z);
      next.rightKneeFlexDeg = kneeFlexDeg;
      next.rightAnkleDeg = ankleDeg;
    }
  };

  if (handleId === 'leftHand' || handleId === 'rightHand') {
    const side = handleId === 'leftHand' ? 'left' : 'right';
    solveSingleArm(side, targetWorld);
    if (mirrorMode) {
      if (side === 'left') {
        next.rightArmPitchDeg = next.leftArmPitchDeg;
        next.rightArmYawDeg = next.leftArmYawDeg;
        next.rightArmAbdDeg = next.leftArmAbdDeg;
        next.rightElbowFlexDeg = next.leftElbowFlexDeg;
      } else {
        next.leftArmPitchDeg = next.rightArmPitchDeg;
        next.leftArmYawDeg = next.rightArmYawDeg;
        next.leftArmAbdDeg = next.rightArmAbdDeg;
        next.leftElbowFlexDeg = next.rightElbowFlexDeg;
      }
    }
  } else if (handleId === 'leftFoot' || handleId === 'rightFoot') {
    const side = handleId === 'leftFoot' ? 'left' : 'right';
    const clampedY = Math.max(FOOT_SOLE_HEIGHT, targetWorld.y);
    if (clampedY > FOOT_SOLE_HEIGHT + 0.03) {
      nextPinFeet = false;
    }
    const goal = new THREE.Vector3(
      targetWorld.x,
      nextPinFeet ? FOOT_SOLE_HEIGHT : clampedY,
      targetWorld.z,
    );
    solveSingleLeg(side, goal, nextPinFeet);
    if (mirrorMode) {
      if (side === 'left') {
        next.rightHipFlexDeg = next.leftHipFlexDeg;
        next.rightHipYawDeg = next.leftHipYawDeg;
        next.rightHipAbdDeg = next.leftHipAbdDeg;
        next.rightKneeFlexDeg = next.leftKneeFlexDeg;
        next.rightAnkleDeg = next.leftAnkleDeg;
      } else {
        next.leftHipFlexDeg = next.rightHipFlexDeg;
        next.leftHipYawDeg = next.rightHipYawDeg;
        next.leftHipAbdDeg = next.rightHipAbdDeg;
        next.leftKneeFlexDeg = next.rightKneeFlexDeg;
        next.leftAnkleDeg = next.rightAnkleDeg;
      }
    }
  } else if (handleId === 'hips') {
    // Remember current foot world positions before moving hips so pinned feet stay planted during squats!
    const prevLeftFoot = getBoneWorldPosition(bones, 'LeftFoot');
    const prevRightFoot = getBoneWorldPosition(bones, 'RightFoot');

    const rigRoot = bones.RigRoot;
    if (rigRoot) {
      rigRoot.updateWorldMatrix(true, false);
      const invRoot = rigRoot.matrixWorld.clone().invert();
      const hipsLocal = targetWorld.clone().applyMatrix4(invRoot);
      next.hipsPos = [
        THREE.MathUtils.clamp(hipsLocal.x, ROM_LIMITS.hipsPosX[0], ROM_LIMITS.hipsPosX[1]),
        THREE.MathUtils.clamp(hipsLocal.y, ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
        THREE.MathUtils.clamp(hipsLocal.z, ROM_LIMITS.hipsPosZ[0], ROM_LIMITS.hipsPosZ[1]),
      ];
    }

    if (nextPinFeet && Math.abs(next.rootPitchDeg) < 30 && Math.abs(next.rootRollDeg) < 30) {
      applyJointPoseToSkeleton(bones, next);
      solveSingleLeg(
        'left',
        new THREE.Vector3(prevLeftFoot.x, FOOT_SOLE_HEIGHT, prevLeftFoot.z),
        true,
      );
      solveSingleLeg(
        'right',
        new THREE.Vector3(prevRightFoot.x, FOOT_SOLE_HEIGHT, prevRightFoot.z),
        true,
      );
    }
  } else if (handleId === 'chest') {
    // Dragging the chest handle tilts the torso (hip hinge pitch + lateral roll) directly in 3D!
    const rigRoot = bones.RigRoot;
    const hipsPos = getBoneWorldPosition(bones, 'Hips');
    const relWorld = targetWorld.clone().sub(hipsPos);
    if (rigRoot) {
      const invRootQ = new THREE.Quaternion();
      rigRoot.getWorldQuaternion(invRootQ);
      invRootQ.invert();
      relWorld.applyQuaternion(invRootQ);
    }
    const pitchRad = Math.atan2(relWorld.z, Math.max(0.08, relWorld.y));
    const rollRad = Math.atan2(-relWorld.x, Math.max(0.08, relWorld.y));
    const prevHipsPitch = next.hipsPitchDeg;
    next.hipsPitchDeg = THREE.MathUtils.clamp(
      r2d(pitchRad),
      JOINT_DEG_LIMITS.hipsPitchDeg[0],
      JOINT_DEG_LIMITS.hipsPitchDeg[1],
    );
    next.spineRollDeg = THREE.MathUtils.clamp(
      r2d(rollRad),
      JOINT_DEG_LIMITS.spineRollDeg[0],
      JOINT_DEG_LIMITS.spineRollDeg[1],
    );

    // If feet are pinned upright, counter-rotate thighs so feet remain planted while hinging!
    if (nextPinFeet && Math.abs(next.rootPitchDeg) < 30 && Math.abs(next.rootRollDeg) < 30) {
      const deltaPitch = next.hipsPitchDeg - prevHipsPitch;
      next.leftHipFlexDeg = THREE.MathUtils.clamp(
        next.leftHipFlexDeg + deltaPitch,
        JOINT_DEG_LIMITS.leftHipFlexDeg[0],
        JOINT_DEG_LIMITS.leftHipFlexDeg[1],
      );
      next.rightHipFlexDeg = THREE.MathUtils.clamp(
        next.rightHipFlexDeg + deltaPitch,
        JOINT_DEG_LIMITS.rightHipFlexDeg[0],
        JOINT_DEG_LIMITS.rightHipFlexDeg[1],
      );
    }
  } else if (handleId === 'leftElbow' || handleId === 'rightElbow') {
    // Dragging elbow handle re-orients the arm bend plane (pole vector) while keeping hand near its current spot!
    const side = handleId === 'leftElbow' ? 'left' : 'right';
    const handWorld = getHandWorldPosition(bones, side);
    const spine = bones.Spine;
    const arm = bones[side === 'left' ? 'LeftArm' : 'RightArm'];
    if (spine && arm) {
      spine.updateWorldMatrix(true, false);
      const invSpine = spine.matrixWorld.clone().invert();
      const elbowInSpine = targetWorld.clone().applyMatrix4(invSpine);
      const poleDir = elbowInSpine.sub(arm.position).normalize();
      solveSingleArm(side, handWorld, poleDir);
      if (mirrorMode) {
        if (side === 'left') {
          next.rightArmPitchDeg = next.leftArmPitchDeg;
          next.rightArmYawDeg = next.leftArmYawDeg;
          next.rightArmAbdDeg = next.leftArmAbdDeg;
          next.rightElbowFlexDeg = next.leftElbowFlexDeg;
        } else {
          next.leftArmPitchDeg = next.rightArmPitchDeg;
          next.leftArmYawDeg = next.rightArmYawDeg;
          next.leftArmAbdDeg = next.rightArmAbdDeg;
          next.leftElbowFlexDeg = next.rightElbowFlexDeg;
        }
      }
    }
  } else if (handleId === 'leftKnee' || handleId === 'rightKnee') {
    // Dragging knee handle adjusts knee flare / hip abduction & rotation while keeping foot anchored!
    const side = handleId === 'leftKnee' ? 'left' : 'right';
    const footWorld = getBoneWorldPosition(bones, side === 'left' ? 'LeftFoot' : 'RightFoot');
    const hips = bones.Hips;
    const upLeg = bones[side === 'left' ? 'LeftUpLeg' : 'RightUpLeg'];
    if (hips && upLeg) {
      hips.updateWorldMatrix(true, false);
      const invHips = hips.matrixWorld.clone().invert();
      const kneeInHips = targetWorld.clone().applyMatrix4(invHips);
      const poleDir = kneeInHips.sub(upLeg.position).normalize();
      solveSingleLeg(side, footWorld, nextPinFeet, poleDir);
      if (mirrorMode) {
        if (side === 'left') {
          next.rightHipFlexDeg = next.leftHipFlexDeg;
          next.rightHipYawDeg = next.leftHipYawDeg;
          next.rightHipAbdDeg = next.leftHipAbdDeg;
          next.rightKneeFlexDeg = next.leftKneeFlexDeg;
          next.rightAnkleDeg = next.leftAnkleDeg;
        } else {
          next.leftHipFlexDeg = next.rightHipFlexDeg;
          next.leftHipYawDeg = next.rightHipYawDeg;
          next.leftHipAbdDeg = next.rightHipAbdDeg;
          next.leftKneeFlexDeg = next.rightKneeFlexDeg;
          next.leftAnkleDeg = next.rightAnkleDeg;
        }
      }
    }
  }

  return { jointPose: clampJointPose(next), pinFeet: nextPinFeet };
}
