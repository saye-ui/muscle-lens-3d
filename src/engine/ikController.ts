import * as THREE from 'three';
import type { FreePoseConfig, IkHandleId, Vec3Tuple } from '../types/anatomy';

export const BONE_NAMES = [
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
 * Exact rest local translations measured from the rigged Z-Anatomy GLB (meters, Y-up).
 * All rest local rotations are exact identity [0, 0, 0, 1].
 */
export const REST_BONE_LOCAL: Record<BoneName, Vec3Tuple> = {
  RigRoot: [0, 0, 0],
  Hips: [0, 0.96, 0],
  Spine: [0, 0.1151, 0],
  Neck: [0, 0.4734, 0],
  LeftArm: [0.1855, 0.399, -0.0084],
  LeftForeArm: [0.0515, -0.3063, -0.0143],
  RightArm: [-0.1855, 0.399, -0.0084],
  RightForeArm: [-0.0515, -0.3063, -0.0143],
  LeftUpLeg: [0.1062, -0.0486, 0.0062],
  LeftLeg: [-0.0232, -0.4568, -0.0275],
  LeftFoot: [-0.0053, -0.3942, 0],
  RightUpLeg: [-0.1062, -0.0486, 0.0062],
  RightLeg: [0.0232, -0.4568, -0.0275],
  RightFoot: [0.0053, -0.3942, 0],
};

/** Wrist/palm effector offset in ForeArm local space (Left side; Right mirrors X). */
export const LEFT_HAND_LOCAL_OFFSET: Vec3Tuple = [0.032, -0.275, 0.028];
export const RIGHT_HAND_LOCAL_OFFSET: Vec3Tuple = [-0.032, -0.275, 0.028];

/** Ground clearance from Foot ankle joint down to sole of foot (meters). */
export const FOOT_SOLE_HEIGHT = 0.0604;

export const ROM_LIMITS = {
  hipsPosX: [-0.45, 0.45] as const,
  hipsPosY: [0.42, 1.15] as const,
  hipsPosZ: [-0.45, 0.45] as const,
  torsoPitchDeg: [-15, 75] as const,
  spineFlexDeg: [-15, 20] as const,
  // Shoulder (radians)
  shoulderX: [THREE.MathUtils.degToRad(-130), THREE.MathUtils.degToRad(48)] as const,
  shoulderY: [THREE.MathUtils.degToRad(-65), THREE.MathUtils.degToRad(65)] as const,
  shoulderAbd: [THREE.MathUtils.degToRad(-22), THREE.MathUtils.degToRad(130)] as const,
  // Elbow (radians, pure X hinge)
  elbowX: [THREE.MathUtils.degToRad(-140), 0] as const,
  // Hip (radians)
  hipX: [THREE.MathUtils.degToRad(-125), THREE.MathUtils.degToRad(32)] as const,
  hipY: [THREE.MathUtils.degToRad(-30), THREE.MathUtils.degToRad(30)] as const,
  hipAbd: [THREE.MathUtils.degToRad(-15), THREE.MathUtils.degToRad(45)] as const,
  // Knee (radians, pure X hinge)
  kneeX: [0, THREE.MathUtils.degToRad(135)] as const,
  // Ankle (radians)
  ankleX: [THREE.MathUtils.degToRad(-40), THREE.MathUtils.degToRad(55)] as const,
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

/**
 * Create a lightweight virtual 14-bone Three.js hierarchy for unit testing or headless evaluation.
 */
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

export function createRestFreePose(): FreePoseConfig {
  const leftWrist = getRestWorldPosition('LeftForeArm').add(
    new THREE.Vector3(...LEFT_HAND_LOCAL_OFFSET),
  );
  const rightWrist = getRestWorldPosition('RightForeArm').add(
    new THREE.Vector3(...RIGHT_HAND_LOCAL_OFFSET),
  );
  const leftFoot = getRestWorldPosition('LeftFoot');
  const rightFoot = getRestWorldPosition('RightFoot');
  const hips = getRestWorldPosition('Hips');

  return {
    targets: {
      leftHand: [leftWrist.x, leftWrist.y, leftWrist.z],
      rightHand: [rightWrist.x, rightWrist.y, rightWrist.z],
      leftFoot: [leftFoot.x, leftFoot.y, leftFoot.z],
      rightFoot: [rightFoot.x, rightFoot.y, rightFoot.z],
      hips: [hips.x, hips.y, hips.z],
    },
    torsoPitchDeg: 0,
    spineFlexDeg: 0,
    mirrorMode: true,
    pinFeet: true,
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

/**
 * Snapshot the live animated skeleton into a FreePoseConfig so users can start free posing
 * directly from any frozen frame of a preset exercise.
 */
export function captureFreePoseFromSkeleton(
  bones: SkeletonBoneMap,
  prevConfig?: Partial<FreePoseConfig>,
): FreePoseConfig {
  const base = createRestFreePose();
  const root = bones.RigRoot;
  if (root) {
    root.updateMatrixWorld(true);
  }

  const leftHand = getHandWorldPosition(bones, 'left');
  const rightHand = getHandWorldPosition(bones, 'right');
  const leftFoot = getBoneWorldPosition(bones, 'LeftFoot');
  const rightFoot = getBoneWorldPosition(bones, 'RightFoot');
  const hipsPos = getBoneWorldPosition(bones, 'Hips');

  // If RigRoot is tilted (e.g., supine bench press or prone plank), fall back gracefully to upright hips
  const rigEuler = new THREE.Euler();
  if (bones.RigRoot) {
    rigEuler.setFromQuaternion(bones.RigRoot.quaternion, 'XYZ');
  }
  const rigTilted = Math.abs(rigEuler.x) > 0.45;

  let torsoPitchDeg = 0;
  let spineFlexDeg = 0;
  if (!rigTilted) {
    if (bones.Hips) {
      const e = new THREE.Euler().setFromQuaternion(bones.Hips.quaternion, 'XYZ');
      torsoPitchDeg = THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(e.x),
        ROM_LIMITS.torsoPitchDeg[0],
        ROM_LIMITS.torsoPitchDeg[1],
      );
    }
    if (bones.Spine) {
      const e = new THREE.Euler().setFromQuaternion(bones.Spine.quaternion, 'XYZ');
      spineFlexDeg = THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(e.x),
        ROM_LIMITS.spineFlexDeg[0],
        ROM_LIMITS.spineFlexDeg[1],
      );
    }
  } else {
    // Prone/supine animations cannot map directly to upright standing IK without resetting RigRoot
    return {
      ...base,
      mirrorMode: prevConfig?.mirrorMode ?? base.mirrorMode,
      pinFeet: prevConfig?.pinFeet ?? base.pinFeet,
      loadPoint: prevConfig?.loadPoint ?? base.loadPoint,
      forceDirection: prevConfig?.forceDirection ?? base.forceDirection,
    };
  }

  return {
    targets: {
      leftHand: [leftHand.x, leftHand.y, leftHand.z],
      rightHand: [rightHand.x, rightHand.y, rightHand.z],
      leftFoot: [leftFoot.x, Math.max(FOOT_SOLE_HEIGHT, leftFoot.y), leftFoot.z],
      rightFoot: [rightFoot.x, Math.max(FOOT_SOLE_HEIGHT, rightFoot.y), rightFoot.z],
      hips: [
        THREE.MathUtils.clamp(hipsPos.x, ROM_LIMITS.hipsPosX[0], ROM_LIMITS.hipsPosX[1]),
        THREE.MathUtils.clamp(hipsPos.y, ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
        THREE.MathUtils.clamp(hipsPos.z, ROM_LIMITS.hipsPosZ[0], ROM_LIMITS.hipsPosZ[1]),
      ],
    },
    torsoPitchDeg: Math.round(torsoPitchDeg),
    spineFlexDeg: Math.round(spineFlexDeg),
    mirrorMode: prevConfig?.mirrorMode ?? true,
    pinFeet: prevConfig?.pinFeet ?? true,
    loadPoint: prevConfig?.loadPoint ?? 'both_hands',
    forceDirection: prevConfig?.forceDirection ?? [0, -1, 0],
  };
}

/**
 * Analytical 2-bone IK solver operating in the parent bone's local coordinate frame.
 * Computes exact upper-segment quaternion (with anatomical pole vector orientation) and
 * pure X-axis hinge angle for elbow/knee, then clamps strictly within physiological ROM.
 */
function solveTwoBoneLimb(params: {
  upperBone: THREE.Object3D;
  lowerBone: THREE.Object3D;
  parentBone: THREE.Object3D;
  targetWorld: THREE.Vector3;
  lowerRestLocal: Vec3Tuple;
  effectorLocalOffset: Vec3Tuple;
  poleDirLocal: THREE.Vector3;
  hingeSign: -1 | 1; // -1 for elbow (flexes to -X), +1 for knee (flexes to +X)
  clampUpperEuler: (e: THREE.Euler) => void;
  clampHingeAngle: (angle: number) => number;
}): void {
  const {
    upperBone,
    lowerBone,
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

  // Law of cosines for interior hinge angle & shoulder/hip swing angle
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
  const interiorBend = Math.PI - Math.acos(cosAngleAtMid); // 0 = straight, >0 = bent
  const hingeAngle = clampHingeAngle(hingeSign * interiorBend);

  // Project pole direction perpendicular to root->target axis to define the anatomical bend plane
  const poleProj = poleDirLocal.clone().addScaledVector(dir, -poleDirLocal.dot(dir));
  if (poleProj.lengthSq() < 1e-5) {
    poleProj.set(0, 0, hingeSign > 0 ? 1 : -1);
    poleProj.addScaledVector(dir, -poleProj.dot(dir));
  }
  poleProj.normalize();

  // Desired direction of upper segment in parent local space
  const upperDir = dir
    .clone()
    .multiplyScalar(Math.cos(alpha))
    .addScaledVector(poleProj, Math.sin(alpha))
    .normalize();

  // Compute rotation aligning uRest -> upperDir, plus twist around upperDir so local +X hinge axis
  // aligns with the anatomical bend-plane normal
  const uRestDir = uRest.clone().normalize();
  const qAlign = new THREE.Quaternion().setFromUnitVectors(uRestDir, upperDir);

  // Desired bend-plane normal:
  // When lowerBone rotates by hingeSign * theta around local +X, a vector pointing along -Y
  // swings toward (hingeSign < 0 ? +Z : -Z), i.e., perpendicular to upperDir toward -poleProj!
  // Check right-hand rule: rot(+X, theta) on (0,-1,0) gives (0, -cos, -sin) -> swings toward -Z.
  // So hinge normal n should satisfy: (hingeSign * n) × upperDir points toward target (opposite poleProj).
  // Wait: lower tip offset from mid is opposite poleProj relative to dir!
  // Specifically: dir = cos(alpha)*upperDir - ... -> effector bends AWAY from poleProj.
  const desiredLowerBendDir = dir
    .clone()
    .addScaledVector(upperDir, -dir.dot(upperDir));

  let qFinal = qAlign.clone();
  if (desiredLowerBendDir.lengthSq() > 1e-6 && Math.abs(hingeAngle) > 0.02) {
    desiredLowerBendDir.normalize();
    // Where does lowerRest go after qAlign + hinge rotation around local +X?
    const qHinge = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), hingeAngle);
    const lAfterHinge = lRest.clone().applyQuaternion(qHinge).applyQuaternion(qAlign);
    const currentLowerBendDir = lAfterHinge
      .clone()
      .addScaledVector(upperDir, -lAfterHinge.dot(upperDir));

    if (currentLowerBendDir.lengthSq() > 1e-6) {
      currentLowerBendDir.normalize();
      const cross = new THREE.Vector3().crossVectors(currentLowerBendDir, desiredLowerBendDir);
      const twistAngle = Math.atan2(cross.dot(upperDir), currentLowerBendDir.dot(desiredLowerBendDir));
      const qTwist = new THREE.Quaternion().setFromAxisAngle(upperDir, twistAngle);
      qFinal = qTwist.multiply(qAlign);
    }
  }

  // Clamp upper bone Euler angles within physiological ROM
  const euler = new THREE.Euler().setFromQuaternion(qFinal, 'XYZ');
  clampUpperEuler(euler);
  upperBone.quaternion.setFromEuler(euler);

  // Set pure single-axis anatomical hinge on lower bone (elbow/knee)
  lowerBone.quaternion.setFromEuler(new THREE.Euler(hingeAngle, 0, 0, 'XYZ'));
}

/**
 * Solve the full 14-bone Z-Anatomy skeleton for a given FreePoseConfig and return the
 * actual achieved world positions of all 5 interactive handles.
 */
export function applyFreePoseIK(
  bones: SkeletonBoneMap,
  config: FreePoseConfig,
): Record<IkHandleId, Vec3Tuple> {
  const rigRoot = bones.RigRoot;
  const hips = bones.Hips;
  const spine = bones.Spine;
  const neck = bones.Neck;

  if (rigRoot) {
    rigRoot.position.set(0, 0, 0);
    rigRoot.quaternion.identity();
  }

  const clampedPitchDeg = THREE.MathUtils.clamp(
    config.torsoPitchDeg,
    ROM_LIMITS.torsoPitchDeg[0],
    ROM_LIMITS.torsoPitchDeg[1],
  );
  const clampedSpineDeg = THREE.MathUtils.clamp(
    config.spineFlexDeg,
    ROM_LIMITS.spineFlexDeg[0],
    ROM_LIMITS.spineFlexDeg[1],
  );

  const hipsPitchRad = THREE.MathUtils.degToRad(clampedPitchDeg);
  const spineFlexRad = THREE.MathUtils.degToRad(clampedSpineDeg);

  if (hips) {
    hips.position.set(
      THREE.MathUtils.clamp(config.targets.hips[0], ROM_LIMITS.hipsPosX[0], ROM_LIMITS.hipsPosX[1]),
      THREE.MathUtils.clamp(config.targets.hips[1], ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
      THREE.MathUtils.clamp(config.targets.hips[2], ROM_LIMITS.hipsPosZ[0], ROM_LIMITS.hipsPosZ[1]),
    );
    hips.quaternion.setFromEuler(new THREE.Euler(hipsPitchRad, 0, 0, 'XYZ'));
  }

  if (spine) {
    spine.position.set(...REST_BONE_LOCAL.Spine);
    spine.quaternion.setFromEuler(new THREE.Euler(spineFlexRad, 0, 0, 'XYZ'));
  }

  if (neck) {
    neck.position.set(...REST_BONE_LOCAL.Neck);
    // Natural gaze compensation when leaning torso forward
    const neckComp = THREE.MathUtils.clamp(-(hipsPitchRad + spineFlexRad) * 0.42, -0.5, 0.25);
    neck.quaternion.setFromEuler(new THREE.Euler(neckComp, 0, 0, 'XYZ'));
  }

  if (rigRoot) {
    rigRoot.updateMatrixWorld(true);
  }

  // Solve Left & Right Arms
  const solveArm = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const sideSign = isLeft ? 1 : -1;
    const upper = bones[isLeft ? 'LeftArm' : 'RightArm'];
    const lower = bones[isLeft ? 'LeftForeArm' : 'RightForeArm'];
    if (!upper || !lower || !spine) return;

    const targetArr = config.targets[isLeft ? 'leftHand' : 'rightHand'];
    const targetWorld = new THREE.Vector3(...targetArr);

    // Anatomical elbow pole vector: points slightly backward and outward (natural humeral plane)
    const poleDir = new THREE.Vector3(0.45 * sideSign, -0.25, -0.86).normalize();

    solveTwoBoneLimb({
      upperBone: upper,
      lowerBone: lower,
      parentBone: spine,
      targetWorld,
      lowerRestLocal: REST_BONE_LOCAL[isLeft ? 'LeftForeArm' : 'RightForeArm'],
      effectorLocalOffset: isLeft ? LEFT_HAND_LOCAL_OFFSET : RIGHT_HAND_LOCAL_OFFSET,
      poleDirLocal: poleDir,
      hingeSign: -1,
      clampUpperEuler: (e) => {
        e.x = THREE.MathUtils.clamp(e.x, ROM_LIMITS.shoulderX[0], ROM_LIMITS.shoulderX[1]);
        e.y = THREE.MathUtils.clamp(e.y, ROM_LIMITS.shoulderY[0], ROM_LIMITS.shoulderY[1]);
        const abd = e.z * sideSign;
        e.z =
          THREE.MathUtils.clamp(abd, ROM_LIMITS.shoulderAbd[0], ROM_LIMITS.shoulderAbd[1]) *
          sideSign;
      },
      clampHingeAngle: (a) => THREE.MathUtils.clamp(a, ROM_LIMITS.elbowX[0], ROM_LIMITS.elbowX[1]),
    });
  };

  // Solve Left & Right Legs
  const solveLeg = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const sideSign = isLeft ? 1 : -1;
    const upper = bones[isLeft ? 'LeftUpLeg' : 'RightUpLeg'];
    const lower = bones[isLeft ? 'LeftLeg' : 'RightLeg'];
    const foot = bones[isLeft ? 'LeftFoot' : 'RightFoot'];
    if (!upper || !lower || !hips) return;

    const targetArr = config.targets[isLeft ? 'leftFoot' : 'rightFoot'];
    const targetWorld = new THREE.Vector3(
      targetArr[0],
      config.pinFeet ? FOOT_SOLE_HEIGHT : Math.max(FOOT_SOLE_HEIGHT, targetArr[1]),
      targetArr[2],
    );

    // Knee bends forward and very slightly outward (anti-valgus)
    const poleDir = new THREE.Vector3(0.14 * sideSign, 0.05, 0.99).normalize();

    solveTwoBoneLimb({
      upperBone: upper,
      lowerBone: lower,
      parentBone: hips,
      targetWorld,
      lowerRestLocal: REST_BONE_LOCAL[isLeft ? 'LeftLeg' : 'RightLeg'],
      effectorLocalOffset: REST_BONE_LOCAL[isLeft ? 'LeftFoot' : 'RightFoot'],
      poleDirLocal: poleDir,
      hingeSign: 1,
      clampUpperEuler: (e) => {
        e.x = THREE.MathUtils.clamp(e.x, ROM_LIMITS.hipX[0], ROM_LIMITS.hipX[1]);
        e.y = THREE.MathUtils.clamp(e.y, ROM_LIMITS.hipY[0], ROM_LIMITS.hipY[1]);
        const abd = e.z * sideSign;
        e.z = THREE.MathUtils.clamp(abd, ROM_LIMITS.hipAbd[0], ROM_LIMITS.hipAbd[1]) * sideSign;
      },
      clampHingeAngle: (a) => THREE.MathUtils.clamp(a, ROM_LIMITS.kneeX[0], ROM_LIMITS.kneeX[1]),
    });

    if (foot) {
      if (config.pinFeet || targetWorld.y <= FOOT_SOLE_HEIGHT + 0.02) {
        // Keep foot flat on floor by counter-rotating accumulated pitch
        const upEuler = new THREE.Euler().setFromQuaternion(upper.quaternion, 'XYZ');
        const loEuler = new THREE.Euler().setFromQuaternion(lower.quaternion, 'XYZ');
        const ankleX = THREE.MathUtils.clamp(
          -(hipsPitchRad + upEuler.x + loEuler.x),
          ROM_LIMITS.ankleX[0],
          ROM_LIMITS.ankleX[1],
        );
        foot.quaternion.setFromEuler(new THREE.Euler(ankleX, 0, 0, 'XYZ'));
      } else {
        foot.quaternion.identity();
      }
    }
  };

  solveArm('left');
  solveArm('right');
  solveLeg('left');
  solveLeg('right');

  if (rigRoot) {
    rigRoot.updateMatrixWorld(true);
  }

  const achievedLeftHand = getHandWorldPosition(bones, 'left');
  const achievedRightHand = getHandWorldPosition(bones, 'right');
  const achievedLeftFoot = getBoneWorldPosition(bones, 'LeftFoot');
  const achievedRightFoot = getBoneWorldPosition(bones, 'RightFoot');
  const achievedHips = getBoneWorldPosition(bones, 'Hips');

  return {
    leftHand: [achievedLeftHand.x, achievedLeftHand.y, achievedLeftHand.z],
    rightHand: [achievedRightHand.x, achievedRightHand.y, achievedRightHand.z],
    leftFoot: [achievedLeftFoot.x, achievedLeftFoot.y, achievedLeftFoot.z],
    rightFoot: [achievedRightFoot.x, achievedRightFoot.y, achievedRightFoot.z],
    hips: [achievedHips.x, achievedHips.y, achievedHips.z],
  };
}
