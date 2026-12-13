import * as THREE from 'three';
import type { MuscleRole, Vec3Tuple } from '../types/anatomy';
import {
  getRestWorldPosition,
  type BoneName,
  type SkeletonBoneMap,
} from './ikController';
import { MUSCLE_ANCHORS } from './stretchCalculator';

/**
 * Per-muscle bulge sensitivity factor:
 * - Fusiform / thick limb & glute muscles peak cleanly (0.95 - 1.15x)
 * - Broad flat sheet muscles (lats, pecs, abs, traps) thicken subtly (0.5 - 0.78x) to stay flush on ribcage
 */
export const MUSCLE_BULGE_SCALE: Record<string, number> = {
  biceps_brachii: 1.18,
  brachialis: 1.0,
  triceps_brachii: 1.08,
  forearm_flexors: 0.85,
  forearm_extensors: 0.85,
  deltoid_anterior: 0.98,
  deltoid_lateral: 1.02,
  deltoid_posterior: 0.95,
  rotator_cuff: 0.65,
  pectoralis_major: 0.78,
  serratus_anterior: 0.52,
  latissimus_dorsi: 0.62,
  teres_major: 0.9,
  trapezius_upper: 0.82,
  trapezius_mid_lower: 0.62,
  erector_spinae: 0.74,
  rectus_abdominis: 0.62,
  obliques: 0.55,
  transversus_abdominis: 0.48,
  gluteus_maximus: 1.05,
  gluteus_medius: 0.88,
  quadriceps: 1.05,
  hamstrings: 1.0,
  adductors: 0.85,
  calves: 1.12,
};

/** Realistic athletic radial displacement bounds (meters): -5.5mm stretch thinning to +9.5mm peak swell */
export const MIN_BULGE_METERS = -0.0055;
export const MAX_BULGE_METERS = 0.0095;

export interface BulgeUniformHandle {
  value: number;
}

const ANCHOR_BY_MUSCLE = new Map(MUSCLE_ANCHORS.map((a) => [a.muscleId, a]));

function mirrorBoneName(boneName: string): BoneName {
  if (boneName.startsWith('Left')) return `Right${boneName.slice(4)}` as BoneName;
  if (boneName.startsWith('Right')) return `Left${boneName.slice(5)}` as BoneName;
  return boneName as BoneName;
}

function mirrorOffset(offset: Vec3Tuple): Vec3Tuple {
  return [-offset[0], offset[1], offset[2]];
}

/**
 * Defensive runtime guard: detect meshes whose normals/winding were inverted by negative-scale
 * FBX mirroring (dot(v - centroid, normal) < 0) and flip winding + normals outward so both left
 * and right muscles ALWAYS shade and bulge symmetrically!
 */
export function ensureOutwardNormals(mesh: THREE.Mesh): boolean {
  const geom = mesh.geometry;
  const posAttr = geom?.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return false;

  let nrmAttr = geom.getAttribute('normal');
  if (!nrmAttr) {
    geom.computeVertexNormals();
    nrmAttr = geom.getAttribute('normal');
  }
  if (!nrmAttr) return false;

  const n = posAttr.count;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += posAttr.getX(i);
    cy += posAttr.getY(i);
    cz += posAttr.getZ(i);
  }
  cx /= n;
  cy /= n;
  cz /= n;

  let dotSum = 0;
  for (let i = 0; i < n; i++) {
    dotSum +=
      (posAttr.getX(i) - cx) * nrmAttr.getX(i) +
      (posAttr.getY(i) - cy) * nrmAttr.getY(i) +
      (posAttr.getZ(i) - cz) * nrmAttr.getZ(i);
  }

  if (dotSum >= 0) return false;

  // Flip triangle winding if indexed
  const index = geom.getIndex();
  if (index) {
    const arr = index.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const tmp = arr[i + 1]!;
      arr[i + 1] = arr[i + 2]!;
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
  }

  // Flip vertex normals outward
  for (let i = 0; i < nrmAttr.count; i++) {
    nrmAttr.setXYZ(i, -nrmAttr.getX(i), -nrmAttr.getY(i), -nrmAttr.getZ(i));
  }
  nrmAttr.needsUpdate = true;
  return true;
}

export interface DeltoidDomeConfig {
  origBone: BoneName;
  insBone: BoneName;
  /** Weight exponent (<1 keeps belly cohesive with humerus to eliminate concave boomerang dip) */
  pExp: number;
  /** Bind-pose Spine-space superior-lateral dome arch unit vector (left side; X mirrored for right) */
  liftDirL: Vec3Tuple;
  /** Maximum dome lift amplitude (meters) scaled by armElev * aBellyWeight (0 at clavicle & humerus ends!) */
  domeGain: number;
}

/**
 * Short shoulder-cap muscles where a narrow weight cliff across the joint pivot causes Z-folding
 * and pure DQS dips concavely during arm elevation. Per-head smooth weight exponents + Spine-space
 * Pose-Space Deformation (PSD) dome lift turn concave bends into a cohesive, convex rounded shoulder cap.
 */
export const DELTOID_DOME_CONFIGS: Record<string, DeltoidDomeConfig> = {
  deltoid_lateral: {
    origBone: 'Spine',
    insBone: 'LeftArm',
    pExp: 0.82,
    liftDirL: [0.32, 0.94, 0.0],
    domeGain: 0.052,
  },
  deltoid_posterior: {
    origBone: 'Spine',
    insBone: 'LeftArm',
    pExp: 0.65,
    liftDirL: [0.24, 0.91, -0.34],
    domeGain: 0.058,
  },
  deltoid_anterior: {
    origBone: 'Spine',
    insBone: 'LeftArm',
    pExp: 0.78,
    liftDirL: [0.24, 0.91, 0.34],
    domeGain: 0.048,
  },
};

export interface DeltoidDomeUniformConfig {
  liftDir: THREE.Vector3;
  domeGain: number;
}

const DEFAULT_DOME_UNIFORM: DeltoidDomeUniformConfig = {
  liftDir: new THREE.Vector3(0, 1, 0),
  domeGain: 0,
};

/**
 * Longer cross-joint limb muscles smoothed with a local 1D Gaussian kernel along their fiber axis
 * so elbow/hip/knee weight cliffs become crease-free while the mid-shaft stays glued to its bone.
 */
const GAUSSIAN_SMOOTH_JOINT_MUSCLES = new Set([
  'biceps_brachii',
  'brachialis',
  'triceps_brachii',
  'forearm_flexors',
  'forearm_extensors',
  'gluteus_maximus',
  'gluteus_medius',
  'adductors',
  'quadriceps',
  'hamstrings',
  'calves',
]);

/**
 * Smooth abrupt cross-joint skinning weight cliffs directly on the SkinnedMesh BufferGeometry at load time:
 * - For shoulder deltoid caps: blends smoothly across the full proximal->distal span with cohesive
 *   arm coupling (`pExp < 1`) so origin & insertion remain bone-locked (<1.5mm) while eliminating folds & dips.
 * - For long limb muscles: applies a local 1D Gaussian filter along fiber coordinate `u` (`sigma = 0.075`)
 *   so elbow/knee/hip creases bend smoothly without pulling the muscle belly off the shaft bone.
 */
export function smoothMuscleSkinWeights(
  mesh: THREE.SkinnedMesh,
  muscleId: string,
  side: 'l' | 'r',
  fiberU: Float32Array,
): boolean {
  const geom = mesh.geometry;
  const skinIndexAttr = geom?.getAttribute('skinIndex');
  const skinWeightAttr = geom?.getAttribute('skinWeight');
  const skeleton = mesh.skeleton;
  if (!skinIndexAttr || !skinWeightAttr || !skeleton) return false;

  const count = skinIndexAttr.count;
  if (count !== fiberU.length || count < 4) return false;

  const capCfg = DELTOID_DOME_CONFIGS[muscleId];
  if (capCfg) {
    const origName = side === 'r' ? mirrorBoneName(capCfg.origBone) : capCfg.origBone;
    const insName = side === 'r' ? mirrorBoneName(capCfg.insBone) : capCfg.insBone;
    const origIdx = skeleton.bones.findIndex((b) => b.name === origName);
    const insIdx = skeleton.bones.findIndex((b) => b.name === insName);
    if (origIdx < 0 || insIdx < 0 || origIdx === insIdx) return false;

    for (let i = 0; i < count; i++) {
      const u = THREE.MathUtils.clamp(fiberU[i]!, 0, 1);
      // Smooth Hermite ramp across the full span (0.04..0.96) with cohesive arm coupling
      const t = THREE.MathUtils.clamp((u - 0.04) / 0.92, 0, 1);
      const sm = t * t * (3 - 2 * t);
      const wIns = Math.pow(sm, capCfg.pExp);
      const wOrig = 1 - wIns;
      skinIndexAttr.setXYZW(i, origIdx, insIdx, 0, 0);
      skinWeightAttr.setXYZW(i, wOrig, wIns, 0, 0);
    }
    skinIndexAttr.needsUpdate = true;
    skinWeightAttr.needsUpdate = true;
    return true;
  }

  if (!GAUSSIAN_SMOOTH_JOINT_MUSCLES.has(muscleId)) return false;

  // Build dense per-vertex bone weight table over the 14 skeleton bones for exact 1D Gaussian smoothing along u
  const numBones = skeleton.bones.length;
  const rawWeights = new Float32Array(count * numBones);
  for (let i = 0; i < count; i++) {
    const base = i * numBones;
    const idxs = [
      Math.round(skinIndexAttr.getX(i)),
      Math.round(skinIndexAttr.getY(i)),
      Math.round(skinIndexAttr.getZ(i)),
      Math.round(skinIndexAttr.getW(i)),
    ];
    const ws = [
      skinWeightAttr.getX(i),
      skinWeightAttr.getY(i),
      skinWeightAttr.getZ(i),
      skinWeightAttr.getW(i),
    ];
    for (let k = 0; k < 4; k++) {
      const bi = idxs[k]!;
      if (bi >= 0 && bi < numBones && ws[k]! > 0) {
        rawWeights[base + bi] = (rawWeights[base + bi] ?? 0) + ws[k]!;
      }
    }
  }

  // Smooth in 32 longitudinal u-bins (O(N) fast, immune to mesh vertex density bias!)
  const BINS = 32;
  const binWeights = new Float32Array(BINS * numBones);
  const binCounts = new Float32Array(BINS);
  for (let i = 0; i < count; i++) {
    const b = Math.min(BINS - 1, Math.max(0, Math.floor(fiberU[i]! * BINS)));
    binCounts[b] = (binCounts[b] ?? 0) + 1;
    const srcBase = i * numBones;
    const dstBase = b * numBones;
    for (let j = 0; j < numBones; j++) {
      binWeights[dstBase + j] = (binWeights[dstBase + j] ?? 0) + rawWeights[srcBase + j]!;
    }
  }
  for (let b = 0; b < BINS; b++) {
    const c = binCounts[b]!;
    if (c > 0) {
      const base = b * numBones;
      for (let j = 0; j < numBones; j++) {
        binWeights[base + j] = binWeights[base + j]! / c;
      }
    }
  }

  // Gaussian filter across bins (sigma = 2.4 bins ≈ 7.5% muscle length — softens elbow/knee cliffs cleanly)
  const sigma = 2.4;
  const inv2Sig2 = 1 / (2 * sigma * sigma);
  const smoothBins = new Float32Array(BINS * numBones);
  for (let b = 0; b < BINS; b++) {
    let wSum = 0;
    const dstBase = b * numBones;
    for (let nb = 0; nb < BINS; nb++) {
      if (binCounts[nb]! === 0) continue;
      const d = b - nb;
      const g = Math.exp(-(d * d) * inv2Sig2);
      wSum += g;
      const srcBase = nb * numBones;
      for (let j = 0; j < numBones; j++) {
        smoothBins[dstBase + j] = (smoothBins[dstBase + j] ?? 0) + binWeights[srcBase + j]! * g;
      }
    }
    if (wSum > 1e-6) {
      for (let j = 0; j < numBones; j++) {
        smoothBins[dstBase + j] = smoothBins[dstBase + j]! / wSum;
      }
    }
  }

  // Write back top-4 normalized bone weights per vertex (keeping extreme tips u<0.03 / u>0.97 crisp)
  const topIdx = [0, 0, 0, 0];
  const topW = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    const u = THREE.MathUtils.clamp(fiberU[i]!, 0, 1);
    const tipFade = Math.min(1, Math.min(u / 0.04, (1 - u) / 0.04));
    const smoothMix = 0.8 * tipFade;
    const fBin = u * (BINS - 1);
    const b0 = Math.floor(fBin);
    const b1 = Math.min(BINS - 1, b0 + 1);
    const frac = fBin - b0;

    topIdx[0] = topIdx[1] = topIdx[2] = topIdx[3] = 0;
    topW[0] = topW[1] = topW[2] = topW[3] = 0;

    for (let j = 0; j < numBones; j++) {
      const origW = rawWeights[i * numBones + j]!;
      const smW = smoothBins[b0 * numBones + j]! * (1 - frac) + smoothBins[b1 * numBones + j]! * frac;
      const w = origW * (1 - smoothMix) + smW * smoothMix;
      if (w <= 1e-4) continue;
      // Insert into top-4 sorted descending
      if (w > topW[3]!) {
        topW[3] = w;
        topIdx[3] = j;
        for (let s = 3; s > 0 && topW[s]! > topW[s - 1]!; s--) {
          const tw = topW[s]!; topW[s] = topW[s - 1]!; topW[s - 1] = tw;
          const ti = topIdx[s]!; topIdx[s] = topIdx[s - 1]!; topIdx[s - 1] = ti;
        }
      }
    }

    const total = topW[0]! + topW[1]! + topW[2]! + topW[3]!;
    if (total > 1e-5) {
      skinIndexAttr.setXYZW(i, topIdx[0]!, topIdx[1]!, topIdx[2]!, topIdx[3]!);
      skinWeightAttr.setXYZW(
        i,
        topW[0]! / total,
        topW[1]! / total,
        topW[2]! / total,
        topW[3]! / total,
      );
    }
  }

  skinIndexAttr.needsUpdate = true;
  skinWeightAttr.needsUpdate = true;
  return true;
}

/**
 * Compute and attach per-vertex `aBellyWeight` (Float32Array in [0, 1]) on a muscle BufferGeometry,
 * repair any inverted FBX-mirror normals, and smooth cross-joint skinning weight cliffs so GPU DQS
 * deforms smoothly around shoulder/elbow/hip/knee bends with zero Z-folding or pop-up artifacts.
 */
export function attachMuscleBellyAttribute(
  mesh: THREE.Mesh,
  muscleId: string,
  side: 'l' | 'r',
): THREE.BufferAttribute | null {
  const geom = mesh.geometry;
  const posAttr = geom?.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return null;

  ensureOutwardNormals(mesh);

  const count = posAttr.count;
  const axis = new THREE.Vector3(0, -1, 0);
  const originRef = new THREE.Vector3(0, 0, 0);
  let resolvedFromBones = false;

  // Prefer exact bone-weighted proximal -> distal axis for shoulder caps so u runs cleanly origin -> insertion
  const capCfg = DELTOID_DOME_CONFIGS[muscleId];
  const skinnedMesh = mesh instanceof THREE.SkinnedMesh ? mesh : null;
  const skinIndexAttr = geom.getAttribute('skinIndex');
  const skinWeightAttr = geom.getAttribute('skinWeight');

  if (capCfg && skinnedMesh?.skeleton && skinIndexAttr && skinWeightAttr) {
    const origName = side === 'r' ? mirrorBoneName(capCfg.origBone) : capCfg.origBone;
    const insName = side === 'r' ? mirrorBoneName(capCfg.insBone) : capCfg.insBone;
    const origIdx = skinnedMesh.skeleton.bones.findIndex((b) => b.name === origName);
    const insIdx = skinnedMesh.skeleton.bones.findIndex((b) => b.name === insName);
    if (origIdx >= 0 && insIdx >= 0 && origIdx !== insIdx) {
      const A0 = new THREE.Vector3();
      const B0 = new THREE.Vector3();
      let wA = 0;
      let wB = 0;
      for (let i = 0; i < count; i++) {
        let wO = 0;
        let wI = 0;
        const ix0 = skinIndexAttr.getX(i), ix1 = skinIndexAttr.getY(i), ix2 = skinIndexAttr.getZ(i), ix3 = skinIndexAttr.getW(i);
        const sw0 = skinWeightAttr.getX(i), sw1 = skinWeightAttr.getY(i), sw2 = skinWeightAttr.getZ(i), sw3 = skinWeightAttr.getW(i);
        if (Math.abs(ix0 - origIdx) < 0.25) wO += sw0;
        if (Math.abs(ix1 - origIdx) < 0.25) wO += sw1;
        if (Math.abs(ix2 - origIdx) < 0.25) wO += sw2;
        if (Math.abs(ix3 - origIdx) < 0.25) wO += sw3;
        if (Math.abs(ix0 - insIdx) < 0.25) wI += sw0;
        if (Math.abs(ix1 - insIdx) < 0.25) wI += sw1;
        if (Math.abs(ix2 - insIdx) < 0.25) wI += sw2;
        if (Math.abs(ix3 - insIdx) < 0.25) wI += sw3;
        const wO2 = wO * wO;
        const wI2 = wI * wI;
        if (wO2 > 1e-4) {
          A0.x += posAttr.getX(i) * wO2;
          A0.y += posAttr.getY(i) * wO2;
          A0.z += posAttr.getZ(i) * wO2;
          wA += wO2;
        }
        if (wI2 > 1e-4) {
          B0.x += posAttr.getX(i) * wI2;
          B0.y += posAttr.getY(i) * wI2;
          B0.z += posAttr.getZ(i) * wI2;
          wB += wI2;
        }
      }
      if (wA > 1e-4 && wB > 1e-4) {
        A0.divideScalar(wA);
        B0.divideScalar(wB);
        const diff = B0.clone().sub(A0);
        if (diff.length() > 0.025) {
          axis.copy(diff).normalize();
          originRef.copy(A0);
          resolvedFromBones = true;
        }
      }
    }
  }

  if (!resolvedFromBones) {
    const anchor = ANCHOR_BY_MUSCLE.get(muscleId);
    if (anchor) {
      const isRight = side === 'r' && anchor.symmetric;
      const origBone = isRight ? mirrorBoneName(anchor.originBone) : (anchor.originBone as BoneName);
      const insBone = isRight
        ? mirrorBoneName(anchor.insertionBone)
        : (anchor.insertionBone as BoneName);
      const origOff = isRight ? mirrorOffset(anchor.originOffset) : anchor.originOffset;
      const insOff = isRight ? mirrorOffset(anchor.insertionOffset) : anchor.insertionOffset;

      const pOrig = getRestWorldPosition(origBone).add(new THREE.Vector3(...origOff));
      const pIns = getRestWorldPosition(insBone).add(new THREE.Vector3(...insOff));
      const diff = pIns.sub(pOrig);
      if (diff.lengthSq() > 1e-5) {
        axis.copy(diff).normalize();
      }
    }
  }

  const projections = new Float32Array(count);
  let minP = Infinity;
  let maxP = -Infinity;

  for (let i = 0; i < count; i++) {
    const p =
      (posAttr.getX(i) - originRef.x) * axis.x +
      (posAttr.getY(i) - originRef.y) * axis.y +
      (posAttr.getZ(i) - originRef.z) * axis.z;
    projections[i] = p;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;
  }

  const span = Math.max(1e-4, maxP - minP);
  const weights = new Float32Array(count);
  const fiberU = new Float32Array(count);
  const bellyPower = capCfg ? 1.35 : 1.5;
  for (let i = 0; i < count; i++) {
    const u = THREE.MathUtils.clamp((projections[i]! - minP) / span, 0, 1);
    fiberU[i] = u;
    weights[i] = Math.pow(Math.sin(Math.PI * u), bellyPower);
  }

  if (skinnedMesh) {
    const smoothed = smoothMuscleSkinWeights(skinnedMesh, muscleId, side, fiberU);
    if (smoothed && capCfg) {
      const dir = new THREE.Vector3(
        side === 'r' ? -capCfg.liftDirL[0] : capCfg.liftDirL[0],
        capCfg.liftDirL[1],
        capCfg.liftDirL[2],
      ).normalize();
      mesh.userData.deltoidDome = {
        liftDir: dir,
        domeGain: capCfg.domeGain,
      } satisfies DeltoidDomeUniformConfig;
    }
  }

  const attr = new THREE.BufferAttribute(weights, 1);
  geom.setAttribute('aBellyWeight', attr);
  return attr;
}

export interface DualQuaternion {
  /** Real (rotation) unit quaternion [x, y, z, w] */
  qr: [number, number, number, number];
  /** Dual (translation) quaternion [x, y, z, w] */
  qd: [number, number, number, number];
}

/**
 * Convert a rigid (or scaled-rigid) 4x4 bone transform matrix to a unit Dual Quaternion (Kavan et al. 2007).
 * Mirrors the exact Shepperd 4-branch GLSL implementation injected into Three.js shaders.
 */
export function matrixToDualQuaternion(m: THREE.Matrix4): DualQuaternion {
  const e = m.elements; // column-major
  // Normalize basis columns so non-unit bone scale never corrupts the rotation quaternion
  let c0x = e[0]!, c0y = e[1]!, c0z = e[2]!;
  let c1x = e[4]!, c1y = e[5]!, c1z = e[6]!;
  let c2x = e[8]!, c2y = e[9]!, c2z = e[10]!;
  const l0 = Math.hypot(c0x, c0y, c0z);
  const l1 = Math.hypot(c1x, c1y, c1z);
  const l2 = Math.hypot(c2x, c2y, c2z);
  if (l0 > 1e-6) { c0x /= l0; c0y /= l0; c0z /= l0; } else { c0x = 1; c0y = 0; c0z = 0; }
  if (l1 > 1e-6) { c1x /= l1; c1y /= l1; c1z /= l1; } else { c1x = 0; c1y = 1; c1z = 0; }
  if (l2 > 1e-6) { c2x /= l2; c2y /= l2; c2z /= l2; } else { c2x = 0; c2y = 0; c2z = 1; }

  // Row-column entries r_{row, col} = c_{col}[row]
  const r00 = c0x, r01 = c1x, r02 = c2x;
  const r10 = c0y, r11 = c1y, r12 = c2y;
  const r20 = c0z, r21 = c1z, r22 = c2z;

  const trace = r00 + r11 + r22;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2.0;
    qw = 0.25 * s;
    qx = (r21 - r12) / s;
    qy = (r02 - r20) / s;
    qz = (r10 - r01) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1.0 + r00 - r11 - r22) * 2.0;
    qw = (r21 - r12) / s;
    qx = 0.25 * s;
    qy = (r01 + r10) / s;
    qz = (r02 + r20) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1.0 + r11 - r00 - r22) * 2.0;
    qw = (r02 - r20) / s;
    qx = (r01 + r10) / s;
    qy = 0.25 * s;
    qz = (r12 + r21) / s;
  } else {
    const s = Math.sqrt(1.0 + r22 - r00 - r11) * 2.0;
    qw = (r10 - r01) / s;
    qx = (r02 + r20) / s;
    qy = (r12 + r21) / s;
    qz = 0.25 * s;
  }

  const qLen = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= qLen;
  qy /= qLen;
  qz /= qLen;
  qw /= qLen;

  const tx = e[12]!;
  const ty = e[13]!;
  const tz = e[14]!;
  const qdx = 0.5 * (tx * qw + ty * qz - tz * qy);
  const qdy = 0.5 * (-tx * qz + ty * qw + tz * qx);
  const qdz = 0.5 * (tx * qy - ty * qx + tz * qw);
  const qdw = 0.5 * (-tx * qx - ty * qy - tz * qz);

  return {
    qr: [qx, qy, qz, qw],
    qd: [qdx, qdy, qdz, qdw],
  };
}

/**
 * Blend weighted bone matrices via Dual Quaternion Linear Blending (DLB) with antipodal sign alignment
 * against the dominant bone weight, and transform a bind-space vertex position.
 */
export function dualQuaternionSkinPoint(
  point: THREE.Vector3,
  boneMatrices: readonly THREE.Matrix4[],
  weights: readonly number[],
): THREE.Vector3 {
  const dqs = boneMatrices.map((mat) => matrixToDualQuaternion(mat));
  let refIdx = 0;
  let maxW = -1;
  for (let i = 0; i < weights.length; i++) {
    if ((weights[i] ?? 0) > maxW) {
      maxW = weights[i]!;
      refIdx = i;
    }
  }
  const refQr = dqs[refIdx]?.qr ?? [0, 0, 0, 1];

  let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  let d0 = 0, d1 = 0, d2 = 0, d3 = 0;
  for (let i = 0; i < dqs.length; i++) {
    const w = weights[i] ?? 0;
    if (w === 0) continue;
    const { qr, qd } = dqs[i]!;
    const dot = refQr[0] * qr[0] + refQr[1] * qr[1] + refQr[2] * qr[2] + refQr[3] * qr[3];
    const s = dot < 0 ? -w : w;
    r0 += s * qr[0];
    r1 += s * qr[1];
    r2 += s * qr[2];
    r3 += s * qr[3];
    d0 += s * qd[0];
    d1 += s * qd[1];
    d2 += s * qd[2];
    d3 += s * qd[3];
  }

  const len = Math.hypot(r0, r1, r2, r3);
  const invLen = len > 1e-6 ? 1 / len : 1;
  r0 *= invLen; r1 *= invLen; r2 *= invLen; r3 *= invLen;
  d0 *= invLen; d1 *= invLen; d2 *= invLen; d3 *= invLen;

  // Rotate point by unit quaternion qr
  const cx1 = 2 * (r1 * point.z - r2 * point.y);
  const cy1 = 2 * (r2 * point.x - r0 * point.z);
  const cz1 = 2 * (r0 * point.y - r1 * point.x);
  const rx = point.x + r3 * cx1 + (r1 * cz1 - r2 * cy1);
  const ry = point.y + r3 * cy1 + (r2 * cx1 - r0 * cz1);
  const rz = point.z + r3 * cz1 + (r0 * cy1 - r1 * cx1);

  // Recover translation t = 2 * qd * conj(qr)
  const tx = 2 * (r3 * d0 - d3 * r0 + (r1 * d2 - r2 * d1));
  const ty = 2 * (r3 * d1 - d3 * r1 + (r2 * d0 - r0 * d2));
  const tz = 2 * (r3 * d2 - d3 * r2 + (r0 * d1 - r1 * d0));

  return new THREE.Vector3(rx + tx, ry + ty, rz + tz);
}

const DQS_COMMON_GLSL = `#include <common>
attribute float aBellyWeight;
uniform float uBulge;
uniform vec3 uDeltoidDomeDir;
uniform float uDeltoidDomeGain;
#ifdef USE_SKINNING
void mat4ToDQ( mat4 m, out vec4 qr, out vec4 qd ) {
  vec3 c0 = m[0].xyz;
  vec3 c1 = m[1].xyz;
  vec3 c2 = m[2].xyz;
  float l0 = length( c0 );
  float l1 = length( c1 );
  float l2 = length( c2 );
  c0 = l0 > 1e-6 ? c0 / l0 : vec3( 1.0, 0.0, 0.0 );
  c1 = l1 > 1e-6 ? c1 / l1 : vec3( 0.0, 1.0, 0.0 );
  c2 = l2 > 1e-6 ? c2 / l2 : vec3( 0.0, 0.0, 1.0 );

  float r00 = c0.x; float r01 = c1.x; float r02 = c2.x;
  float r10 = c0.y; float r11 = c1.y; float r12 = c2.y;
  float r20 = c0.z; float r21 = c1.z; float r22 = c2.z;
  float tr = r00 + r11 + r22;

  if ( tr > 0.0 ) {
    float s = sqrt( tr + 1.0 ) * 2.0;
    qr = vec4( ( r21 - r12 ) / s, ( r02 - r20 ) / s, ( r10 - r01 ) / s, 0.25 * s );
  } else if ( r00 > r11 && r00 > r22 ) {
    float s = sqrt( 1.0 + r00 - r11 - r22 ) * 2.0;
    qr = vec4( 0.25 * s, ( r01 + r10 ) / s, ( r02 + r20 ) / s, ( r21 - r12 ) / s );
  } else if ( r11 > r22 ) {
    float s = sqrt( 1.0 + r11 - r00 - r22 ) * 2.0;
    qr = vec4( ( r01 + r10 ) / s, 0.25 * s, ( r12 + r21 ) / s, ( r02 - r20 ) / s );
  } else {
    float s = sqrt( 1.0 + r22 - r00 - r11 ) * 2.0;
    qr = vec4( ( r02 + r20 ) / s, ( r12 + r21 ) / s, 0.25 * s, ( r10 - r01 ) / s );
  }
  qr = normalize( qr );

  vec3 t = m[3].xyz;
  qd = vec4(
    0.5 * (  t.x * qr.w + t.y * qr.z - t.z * qr.y ),
    0.5 * ( -t.x * qr.z + t.y * qr.w + t.z * qr.x ),
    0.5 * (  t.x * qr.y - t.y * qr.x + t.z * qr.w ),
    0.5 * ( -t.x * qr.x - t.y * qr.y - t.z * qr.z )
  );
}

vec3 dqRotate( vec4 q, vec3 v ) {
  vec3 t = 2.0 * cross( q.xyz, v );
  return v + q.w * t + cross( q.xyz, t );
}

vec3 dqTransformPoint( vec4 qr, vec4 qd, vec3 v ) {
  vec3 r = dqRotate( qr, v );
  vec3 t = 2.0 * ( qr.w * qd.xyz - qd.w * qr.xyz + cross( qr.xyz, qd.xyz ) );
  return r + t;
}
#endif`;

const DQS_SKINBASE_GLSL = `#include <skinbase_vertex>
#ifdef USE_SKINNING
  vec4 qrX, qdX, qrY, qdY, qrZ, qdZ, qrW, qdW;
  mat4ToDQ( boneMatX, qrX, qdX );
  mat4ToDQ( boneMatY, qrY, qdY );
  mat4ToDQ( boneMatZ, qrZ, qdZ );
  mat4ToDQ( boneMatW, qrW, qdW );

  vec4 refQr = qrX;
  float maxW = skinWeight.x;
  if ( skinWeight.y > maxW ) { refQr = qrY; maxW = skinWeight.y; }
  if ( skinWeight.z > maxW ) { refQr = qrZ; maxW = skinWeight.z; }
  if ( skinWeight.w > maxW ) { refQr = qrW; }

  float sX = dot( refQr, qrX ) < 0.0 ? -1.0 : 1.0;
  float sY = dot( refQr, qrY ) < 0.0 ? -1.0 : 1.0;
  float sZ = dot( refQr, qrZ ) < 0.0 ? -1.0 : 1.0;
  float sW = dot( refQr, qrW ) < 0.0 ? -1.0 : 1.0;

  vec4 dqsQr = ( sX * skinWeight.x ) * qrX
             + ( sY * skinWeight.y ) * qrY
             + ( sZ * skinWeight.z ) * qrZ
             + ( sW * skinWeight.w ) * qrW;
  vec4 dqsQd = ( sX * skinWeight.x ) * qdX
             + ( sY * skinWeight.y ) * qdY
             + ( sZ * skinWeight.z ) * qdZ
             + ( sW * skinWeight.w ) * qdW;

  float dqsLen = length( dqsQr );
  float invDqsLen = dqsLen > 1e-6 ? ( 1.0 / dqsLen ) : 1.0;
  dqsQr *= invDqsLen;
  dqsQd *= invDqsLen;
#endif`;

const DQS_SKINNORMAL_GLSL = `#ifdef USE_SKINNING
  vec3 bindNorm = mat3( bindMatrix ) * objectNormal;
  objectNormal = mat3( bindMatrixInverse ) * dqRotate( dqsQr, bindNorm );
  #ifdef USE_TANGENT
    vec3 bindTan = mat3( bindMatrix ) * objectTangent;
    objectTangent = mat3( bindMatrixInverse ) * dqRotate( dqsQr, bindTan );
  #endif
#endif`;

const DQS_BEGIN_VERTEX_GLSL = `#include <begin_vertex>
float bulgeNLen = length( normal );
vec3 restBulgeNormal = bulgeNLen > 1e-6 ? ( normal / bulgeNLen ) : vec3( 0.0, 1.0, 0.0 );
transformed += restBulgeNormal * ( uBulge * aBellyWeight );`;

const DQS_SKINNING_VERTEX_GLSL = `#ifdef USE_SKINNING
  vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
  vec3 dqPos = dqTransformPoint( dqsQr, dqsQd, skinVertex.xyz );
  if ( uDeltoidDomeGain > 0.0001 ) {
    // Orientation-invariant Pose-Space Deltoid Dome Lift:
    // qrX = Spine rotation, qrY = Arm rotation (set by smoothMuscleSkinWeights).
    // armElev = 0.0 at rest (0°), ~0.45 at 85° pull-up/press, ~0.76 at 122° overhead.
    // Multiplied by aBellyWeight so clavicle/acromion/humerus attachments stay 100% bone-locked!
    vec3 armDownW = dqRotate( qrY, vec3( 0.0, -1.0, 0.0 ) );
    vec3 spineUpW = dqRotate( qrX, vec3( 0.0,  1.0, 0.0 ) );
    float armElev = clamp( 0.5 * ( dot( armDownW, spineUpW ) + 1.0 ), 0.0, 1.0 );
    vec3 liftW = dqRotate( qrX, uDeltoidDomeDir );
    dqPos += liftW * ( uDeltoidDomeGain * armElev * aBellyWeight );
  }
  transformed = ( bindMatrixInverse * vec4( dqPos, 1.0 ) ).xyz;
#endif`;

/**
 * Patch a Three.js MeshStandardMaterial vertex shader with:
 * 1) GPU Dual Quaternion Skinning (DQS — Kavan et al. SIGGRAPH 2007) replacing LBS to eliminate
 *    joint volume collapse ("candy-wrapper" / V-dent pinching).
 * 2) Pre-skinning volume-preserving muscle belly bulge strictly along bind-pose `normal`.
 * 3) Orientation-invariant Pose-Space Deltoid Dome Lift so abducted deltoids arch convexly over
 *    the shoulder joint instead of dipping/bending concavely while keeping ends bone-locked.
 */
export function patchMuscleVertexShaderWithDQS(vertexShader: string): string {
  return vertexShader
    .replace('#include <common>', DQS_COMMON_GLSL)
    .replace('#include <skinbase_vertex>', DQS_SKINBASE_GLSL)
    .replace('#include <skinnormal_vertex>', DQS_SKINNORMAL_GLSL)
    .replace('#include <begin_vertex>', DQS_BEGIN_VERTEX_GLSL)
    .replace('#include <skinning_vertex>', DQS_SKINNING_VERTEX_GLSL);
}

/**
 * Install GPU Dual Quaternion Skinning (DQS) + Pose-Space Deltoid Dome Lift + volume-preserving
 * muscle belly bulge on a muscle material.
 */
export function installBulgeShaderOnMaterial(
  mat: THREE.MeshStandardMaterial,
  deltoidDome?: DeltoidDomeUniformConfig,
): BulgeUniformHandle {
  if (mat.userData.bulgeUniform) {
    return mat.userData.bulgeUniform as BulgeUniformHandle;
  }

  const domeCfg = deltoidDome ?? DEFAULT_DOME_UNIFORM;
  const bulgeUniform: BulgeUniformHandle = { value: 0 };
  mat.userData.bulgeUniform = bulgeUniform;
  mat.customProgramCacheKey = () => 'muscle_lens_dqs_psd_dome_v5';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBulge = bulgeUniform;
    shader.uniforms.uDeltoidDomeDir = { value: domeCfg.liftDir.clone() };
    shader.uniforms.uDeltoidDomeGain = { value: domeCfg.domeGain };
    shader.vertexShader = patchMuscleVertexShaderWithDQS(shader.vertexShader);
  };

  mat.needsUpdate = true;
  return bulgeUniform;
}

export interface ComputeBulgeParams {
  muscleId: string;
  strain: number; // < 0 shortened, > 0 stretched (continuous)
  activationWeight: number; // 0..100
  role: MuscleRole | null;
  effortFactor: number; // Continuous 0..1 rep effort envelope (ZERO step discontinuity!)
  bulgeIntensity: number; // 0..1.8 (user slider)
}

/**
 * Compute C1-continuous, smooth Hill-type muscle radial displacement (meters):
 * 1) Continuous Poisson volume preservation: shortening (-strain) swells smoothly, lengthening (+strain) thins smoothly.
 * 2) Continuous active contractile tension driven by smooth `effortFactor` (0 -> peak -> 0) — NEVER steps abruptly at phase 0.5!
 */
export function computeMuscleBulgeMeters(params: ComputeBulgeParams): number {
  const { muscleId, strain, activationWeight, role, effortFactor, bulgeIntensity } = params;
  if (bulgeIntensity <= 0.001) return 0;

  const muscleScale = MUSCLE_BULGE_SCALE[muscleId] ?? 0.9;
  const clampedStrain = THREE.MathUtils.clamp(strain, -0.45, 0.55);
  const clampedEffort = THREE.MathUtils.clamp(effortFactor, 0, 1);

  // 1. Continuous geometric volume preservation (shortening swells, lengthening thins)
  const poissonBulge = -clampedStrain * 0.022;

  // 2. Smooth active contractile pump (peaks continuously with effortFactor, zero phase-boundary cliff!)
  let activeBulge = 0;
  if (activationWeight > 0 && role) {
    const normWeight = Math.min(1, activationWeight / 45);
    const roleGain = role === 'primary' ? 1.0 : role === 'synergist' ? 0.65 : 0.35;
    // Slight baseline muscle tone (0.15) + continuous ramp to full contraction (0.85 * effortFactor)
    const smoothTone = 0.15 + 0.85 * clampedEffort;
    activeBulge = normWeight * roleGain * smoothTone * 0.0072;
  }

  const raw = (poissonBulge + activeBulge) * muscleScale * bulgeIntensity;
  return THREE.MathUtils.clamp(raw, MIN_BULGE_METERS, MAX_BULGE_METERS);
}

export interface LineOfPullSegment {
  muscleId: string;
  side: 'l' | 'r';
  originWorld: THREE.Vector3;
  insertionWorld: THREE.Vector3;
  length: number;
}

export function resolveMuscleLineOfPull(
  bones: SkeletonBoneMap,
  muscleId: string,
  sides: Array<'l' | 'r'> = ['l', 'r'],
): LineOfPullSegment[] {
  const anchor = ANCHOR_BY_MUSCLE.get(muscleId);
  if (!anchor) return [];

  if (bones.RigRoot) {
    bones.RigRoot.updateMatrixWorld(true);
  }

  const segments: LineOfPullSegment[] = [];
  for (const side of sides) {
    const isRight = side === 'r' && anchor.symmetric;
    const origBoneName = isRight
      ? mirrorBoneName(anchor.originBone)
      : (anchor.originBone as BoneName);
    const insBoneName = isRight
      ? mirrorBoneName(anchor.insertionBone)
      : (anchor.insertionBone as BoneName);

    const origBone = bones[origBoneName];
    const insBone = bones[insBoneName];
    if (!origBone || !insBone) continue;

    const origOff = isRight ? mirrorOffset(anchor.originOffset) : anchor.originOffset;
    const insOff = isRight ? mirrorOffset(anchor.insertionOffset) : anchor.insertionOffset;

    const originWorld = new THREE.Vector3(...origOff).applyMatrix4(origBone.matrixWorld);
    const insertionWorld = new THREE.Vector3(...insOff).applyMatrix4(insBone.matrixWorld);
    const length = originWorld.distanceTo(insertionWorld);
    if (length < 0.02) continue;

    segments.push({
      muscleId,
      side,
      originWorld,
      insertionWorld,
      length,
    });
  }

  return segments;
}
