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

/**
 * Limb & shoulder cross-joint muscles that bend >70° on the concave (shortening) side.
 * Broad 2D torso sheets (lats, pecs, traps, abs, erectors) remain on pure DQS to preserve ribcage wrap.
 */
export const CONTRACTILE_FIBER_BONE_PAIRS: Record<string, [BoneName, BoneName]> = {
  deltoid_lateral: ['Spine', 'LeftArm'],
  deltoid_anterior: ['Spine', 'LeftArm'],
  deltoid_posterior: ['Spine', 'LeftArm'],
  biceps_brachii: ['LeftArm', 'LeftForeArm'],
  brachialis: ['LeftArm', 'LeftForeArm'],
  triceps_brachii: ['LeftArm', 'LeftForeArm'],
  forearm_flexors: ['LeftArm', 'LeftForeArm'],
  forearm_extensors: ['LeftArm', 'LeftForeArm'],
  gluteus_maximus: ['Hips', 'LeftUpLeg'],
  gluteus_medius: ['Hips', 'LeftUpLeg'],
  adductors: ['Hips', 'LeftUpLeg'],
  quadriceps: ['LeftUpLeg', 'LeftLeg'],
  hamstrings: ['LeftUpLeg', 'LeftLeg'],
  calves: ['LeftUpLeg', 'LeftLeg'],
};

export interface ContractileFiberConfig {
  enabled: boolean;
  origBoneIdx: number;
  insBoneIdx: number;
  restA: THREE.Vector3;
  restB: THREE.Vector3;
  midInsWeight: number;
}

const DEFAULT_CONTRACTILE_CONFIG: ContractileFiberConfig = {
  enabled: false,
  origBoneIdx: 0,
  insBoneIdx: 0,
  restA: new THREE.Vector3(0, 0, 0),
  restB: new THREE.Vector3(0, -1, 0),
  midInsWeight: 0.5,
};

/**
 * Compute and attach per-vertex `aBellyWeight` and `aFiberU` attributes on a muscle BufferGeometry,
 * and derive the muscle's exact proximal->distal Contractile Fiber-Curve Skinning (CFCS) endpoints
 * directly from its SkinnedMesh bone weights.
 * Automatically repairs inverted normals first so left/right sides shade and bulge symmetrically.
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
  let fiberConfig: ContractileFiberConfig = {
    ...DEFAULT_CONTRACTILE_CONFIG,
    restA: new THREE.Vector3(0, 0, 0),
    restB: new THREE.Vector3(0, -1, 0),
  };

  // Resolve exact proximal -> distal axis from SkinnedMesh bone weights for contractile cross-joint muscles
  const pairSpec = CONTRACTILE_FIBER_BONE_PAIRS[muscleId];
  const skinIndexAttr = geom.getAttribute('skinIndex');
  const skinWeightAttr = geom.getAttribute('skinWeight');
  const skinnedMesh = mesh instanceof THREE.SkinnedMesh ? mesh : null;

  const axis = new THREE.Vector3(0, -1, 0);
  let originRef = new THREE.Vector3(0, 0, 0);
  let resolvedFromBones = false;

  if (pairSpec && skinnedMesh?.skeleton && skinIndexAttr && skinWeightAttr) {
    const origName = side === 'r' ? mirrorBoneName(pairSpec[0]) : pairSpec[0];
    const insName = side === 'r' ? mirrorBoneName(pairSpec[1]) : pairSpec[1];
    const origIdx = skinnedMesh.skeleton.bones.findIndex((b) => b.name === origName);
    const insIdx = skinnedMesh.skeleton.bones.findIndex((b) => b.name === insName);

    if (origIdx >= 0 && insIdx >= 0 && origIdx !== insIdx) {
      const A0 = new THREE.Vector3();
      const B0 = new THREE.Vector3();
      let wASum = 0;
      let wBSum = 0;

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
          wASum += wO2;
        }
        if (wI2 > 1e-4) {
          B0.x += posAttr.getX(i) * wI2;
          B0.y += posAttr.getY(i) * wI2;
          B0.z += posAttr.getZ(i) * wI2;
          wBSum += wI2;
        }
      }

      if (wASum > 1e-4 && wBSum > 1e-4) {
        A0.divideScalar(wASum);
        B0.divideScalar(wBSum);
        const diff = B0.clone().sub(A0);
        if (diff.length() > 0.025) {
          axis.copy(diff).normalize();
          originRef.copy(A0);
          resolvedFromBones = true;

          // Compute projections along bone-weighted proximal -> distal axis
          let minP = Infinity;
          let maxP = -Infinity;
          const proj = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            const p =
              (posAttr.getX(i) - A0.x) * axis.x +
              (posAttr.getY(i) - A0.y) * axis.y +
              (posAttr.getZ(i) - A0.z) * axis.z;
            proj[i] = p;
            if (p < minP) minP = p;
            if (p > maxP) maxP = p;
          }

          const span = Math.max(1e-4, maxP - minP);
          const restA = A0.clone().addScaledVector(axis, minP);
          const restB = A0.clone().addScaledVector(axis, maxP);

          // Sample the mesh's actual insertion bone weight near mid-belly (u in [0.4, 0.6])
          // so the Bézier control point stays anatomically centered even when the hinge pivot is off-center!
          let midInsSum = 0;
          let midCount = 0;
          const fiberU = new Float32Array(count);
          const bellyWeights = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            const u = THREE.MathUtils.clamp((proj[i]! - minP) / span, 0, 1);
            fiberU[i] = u;
            bellyWeights[i] = Math.pow(Math.sin(Math.PI * u), 1.5);
            if (u >= 0.4 && u <= 0.6) {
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
              const pairSum = wO + wI;
              if (pairSum > 0.1) {
                midInsSum += wI / pairSum;
                midCount += 1;
              }
            }
          }

          fiberConfig = {
            enabled: true,
            origBoneIdx: origIdx,
            insBoneIdx: insIdx,
            restA,
            restB,
            midInsWeight: midCount > 0 ? THREE.MathUtils.clamp(midInsSum / midCount, 0, 1) : 0.5,
          };
          mesh.userData.contractileFiber = fiberConfig;

          const bellyAttr = new THREE.BufferAttribute(bellyWeights, 1);
          geom.setAttribute('aBellyWeight', bellyAttr);
          geom.setAttribute('aFiberU', new THREE.BufferAttribute(fiberU, 1));
          return bellyAttr;
        }
      }
    }
  }

  // Fallback for broad torso sheets & non-skinned test meshes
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
  for (let i = 0; i < count; i++) {
    const u = THREE.MathUtils.clamp((projections[i]! - minP) / span, 0, 1);
    fiberU[i] = u;
    weights[i] = Math.pow(Math.sin(Math.PI * u), 1.5);
  }

  mesh.userData.contractileFiber = fiberConfig;
  const attr = new THREE.BufferAttribute(weights, 1);
  geom.setAttribute('aBellyWeight', attr);
  geom.setAttribute('aFiberU', new THREE.BufferAttribute(fiberU, 1));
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
attribute float aFiberU;
uniform float uBulge;
uniform float uContractileEnabled;
uniform float uOrigBoneIdx;
uniform float uInsBoneIdx;
uniform vec3 uRestA;
uniform vec3 uRestB;
uniform float uMidInsWeight;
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

vec4 quatFromUnitVectors( vec3 vFrom, vec3 vTo ) {
  float r = dot( vFrom, vTo ) + 1.0;
  vec3 c;
  if ( r < 1e-4 ) {
    r = 0.0;
    c = abs( vFrom.x ) > abs( vFrom.z )
      ? vec3( -vFrom.y, vFrom.x, 0.0 )
      : vec3( 0.0, -vFrom.z, vFrom.y );
  } else {
    c = cross( vFrom, vTo );
  }
  return normalize( vec4( c, r ) );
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

  // Contractile Fiber-Curve Skinning (CFCS): eliminates concave joint-bend Z-folding by
  // smoothly shortening fibers axially along a taut Quadratic Bezier with volume-preserving swell!
  float cfcsBlend = 0.0;
  vec3 cfcsBindA = vec3( 0.0 );
  vec3 cfcsBindB = vec3( 0.0 );
  vec3 cfcsPosedC = vec3( 0.0 );
  vec4 cfcsSwingQ = vec4( 0.0, 0.0, 0.0, 1.0 );
  float cfcsSwell = 1.0;

  if ( uContractileEnabled > 0.5 ) {
    cfcsBindA = ( bindMatrix * vec4( uRestA, 1.0 ) ).xyz;
    cfcsBindB = ( bindMatrix * vec4( uRestB, 1.0 ) ).xyz;
    vec3 restAxis = cfcsBindB - cfcsBindA;
    float restLen = max( length( restAxis ), 1e-4 );
    vec3 restDir = restAxis / restLen;

    mat4 mOrig = getBoneMatrix( uOrigBoneIdx );
    mat4 mIns  = getBoneMatrix( uInsBoneIdx );
    vec3 posedA = ( mOrig * vec4( cfcsBindA, 1.0 ) ).xyz;
    vec3 posedB = ( mIns  * vec4( cfcsBindB, 1.0 ) ).xyz;
    float posedLen = max( length( posedB - posedA ), 1e-4 );
    float strainRatio = posedLen / restLen;

    // Only engage CFCS on vertices belonging to this muscle's joint pair (preserves 2-joint proximal tendons)
    float pairW = 0.0;
    if ( abs( skinIndex.x - uOrigBoneIdx ) < 0.25 || abs( skinIndex.x - uInsBoneIdx ) < 0.25 ) pairW += skinWeight.x;
    if ( abs( skinIndex.y - uOrigBoneIdx ) < 0.25 || abs( skinIndex.y - uInsBoneIdx ) < 0.25 ) pairW += skinWeight.y;
    if ( abs( skinIndex.z - uOrigBoneIdx ) < 0.25 || abs( skinIndex.z - uInsBoneIdx ) < 0.25 ) pairW += skinWeight.z;
    if ( abs( skinIndex.w - uOrigBoneIdx ) < 0.25 || abs( skinIndex.w - uInsBoneIdx ) < 0.25 ) pairW += skinWeight.w;

    cfcsBlend = smoothstep( 0.99, 0.78, strainRatio ) * smoothstep( 0.65, 0.98, pairW );

    if ( cfcsBlend > 0.001 ) {
      vec4 qrOrig, qdOrig, qrIns, qdIns;
      mat4ToDQ( mOrig, qrOrig, qdOrig );
      mat4ToDQ( mIns, qrIns, qdIns );
      float sMid = dot( qrOrig, qrIns ) < 0.0 ? -1.0 : 1.0;
      vec4 midQr = ( 1.0 - uMidInsWeight ) * qrOrig + ( sMid * uMidInsWeight ) * qrIns;
      vec4 midQd = ( 1.0 - uMidInsWeight ) * qdOrig + ( sMid * uMidInsWeight ) * qdIns;
      float midLen = length( midQr );
      float invMidLen = midLen > 1e-6 ? ( 1.0 / midLen ) : 1.0;
      midQr *= invMidLen;
      midQd *= invMidLen;

      vec3 restMid = 0.5 * ( cfcsBindA + cfcsBindB );
      vec3 dqsMid = dqTransformPoint( midQr, midQd, restMid );
      vec3 chordMid = 0.5 * ( posedA + posedB );
      // Pull midpoint smoothly toward taut line of pull while preserving gentle capsule clearance
      vec3 posedM = mix( dqsMid, chordMid, 0.78 );

      float fu = clamp( aFiberU, 0.0, 1.0 );
      float fom = 1.0 - fu;
      cfcsPosedC = ( fom * fom ) * posedA + ( 2.0 * fom * fu ) * posedM + ( fu * fu ) * posedB;

      vec3 rawTan = 2.0 * fom * ( posedM - posedA ) + 2.0 * fu * ( posedB - posedM );
      float tanLen = length( rawTan );
      vec3 bezTan = tanLen > 1e-5 ? ( rawTan / tanLen ) : normalize( posedB - posedA );

      vec3 dqsDir = normalize( dqRotate( dqsQr, restDir ) );
      cfcsSwingQ = quatFromUnitVectors( dqsDir, bezTan );

      // True Poisson volume-preserving radial contraction swell (tapered smoothly to 1.0 at tendon ends)
      float poissonGain = clamp( sqrt( 1.0 / max( strainRatio, 0.52 ) ) - 1.0, 0.0, 0.28 );
      cfcsSwell = 1.0 + poissonGain * pow( sin( 3.14159265 * fu ), 1.2 );
    }
  }
#endif`;

const DQS_SKINNORMAL_GLSL = `#ifdef USE_SKINNING
  vec3 bindNorm = mat3( bindMatrix ) * objectNormal;
  vec3 dqsNorm = dqRotate( dqsQr, bindNorm );
  if ( cfcsBlend > 0.001 ) {
    vec3 fiberNorm = dqRotate( cfcsSwingQ, dqsNorm );
    dqsNorm = normalize( mix( dqsNorm, fiberNorm, cfcsBlend ) );
  }
  objectNormal = mat3( bindMatrixInverse ) * dqsNorm;
  #ifdef USE_TANGENT
    vec3 bindTan = mat3( bindMatrix ) * objectTangent;
    vec3 dqsTan = dqRotate( dqsQr, bindTan );
    if ( cfcsBlend > 0.001 ) {
      dqsTan = normalize( mix( dqsTan, dqRotate( cfcsSwingQ, dqsTan ), cfcsBlend ) );
    }
    objectTangent = mat3( bindMatrixInverse ) * dqsTan;
  #endif
#endif`;

const DQS_BEGIN_VERTEX_GLSL = `#include <begin_vertex>
float bulgeNLen = length( normal );
vec3 restBulgeNormal = bulgeNLen > 1e-6 ? ( normal / bulgeNLen ) : vec3( 0.0, 1.0, 0.0 );
transformed += restBulgeNormal * ( uBulge * aBellyWeight );`;

const DQS_SKINNING_VERTEX_GLSL = `#ifdef USE_SKINNING
  vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
  vec3 dqPos = dqTransformPoint( dqsQr, dqsQd, skinVertex.xyz );
  vec3 finalSkinPos = dqPos;
  if ( cfcsBlend > 0.001 ) {
    vec3 restC = mix( cfcsBindA, cfcsBindB, clamp( aFiberU, 0.0, 1.0 ) );
    vec3 restOff = skinVertex.xyz - restC;
    vec3 fiberOff = dqRotate( cfcsSwingQ, dqRotate( dqsQr, restOff ) ) * cfcsSwell;
    vec3 fiberPos = cfcsPosedC + fiberOff;
    finalSkinPos = mix( dqPos, fiberPos, cfcsBlend );
  }
  transformed = ( bindMatrixInverse * vec4( finalSkinPos, 1.0 ) ).xyz;
#endif`;

/**
 * Patch a Three.js MeshStandardMaterial vertex shader with:
 * 1) GPU Dual Quaternion Skinning (DQS — Kavan et al. SIGGRAPH 2007) replacing LBS to eliminate
 *    joint volume collapse ("candy-wrapper" / V-dent pinching).
 * 2) GPU Contractile Fiber-Curve Skinning (CFCS) for shortening cross-joint muscles to eliminate
 *    concave Z-folding / shark-fin buckling and convert excess arc length into real axial contraction
 *    with Poisson volume-preserving belly thickening.
 * 3) Pre-skinning volume-preserving muscle belly bulge along bind-pose `normal`.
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
 * Install GPU Dual Quaternion Skinning (DQS) + Contractile Fiber-Curve Skinning (CFCS) +
 * volume-preserving muscle belly bulge on a muscle material.
 */
export function installBulgeShaderOnMaterial(
  mat: THREE.MeshStandardMaterial,
  fiberConfig?: ContractileFiberConfig,
): BulgeUniformHandle {
  if (mat.userData.bulgeUniform) {
    return mat.userData.bulgeUniform as BulgeUniformHandle;
  }

  const cfg = fiberConfig ?? DEFAULT_CONTRACTILE_CONFIG;
  const bulgeUniform: BulgeUniformHandle = { value: 0 };
  mat.userData.bulgeUniform = bulgeUniform;
  mat.customProgramCacheKey = () => 'muscle_lens_dqs_cfcs_bulge_v3';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBulge = bulgeUniform;
    shader.uniforms.uContractileEnabled = { value: cfg.enabled ? 1.0 : 0.0 };
    shader.uniforms.uOrigBoneIdx = { value: cfg.origBoneIdx };
    shader.uniforms.uInsBoneIdx = { value: cfg.insBoneIdx };
    shader.uniforms.uRestA = { value: cfg.restA.clone() };
    shader.uniforms.uRestB = { value: cfg.restB.clone() };
    shader.uniforms.uMidInsWeight = { value: cfg.midInsWeight };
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
