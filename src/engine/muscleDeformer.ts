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
 * Compute and attach per-vertex `aBellyWeight` (Float32Array in [0, 1]) on a muscle BufferGeometry.
 * Automatically repairs inverted normals first so left/right sides bulge symmetrically.
 * Tendon ends near origin & insertion evaluate to 0.0 (locked flush to bone),
 * while the central muscle belly evaluates to 1.0 (smooth sin(pi * u)^1.5 envelope).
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

  const anchor = ANCHOR_BY_MUSCLE.get(muscleId);
  const axis = new THREE.Vector3(0, -1, 0);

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

  const count = posAttr.count;
  const projections = new Float32Array(count);
  let minP = Infinity;
  let maxP = -Infinity;

  for (let i = 0; i < count; i++) {
    const p =
      posAttr.getX(i) * axis.x + posAttr.getY(i) * axis.y + posAttr.getZ(i) * axis.z;
    projections[i] = p;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;
  }

  const span = Math.max(1e-4, maxP - minP);
  const weights = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = THREE.MathUtils.clamp((projections[i]! - minP) / span, 0, 1);
    weights[i] = Math.pow(Math.sin(Math.PI * u), 1.5);
  }

  const attr = new THREE.BufferAttribute(weights, 1);
  geom.setAttribute('aBellyWeight', attr);
  return attr;
}

/**
 * Inject GPU volume-preserving muscle belly displacement into a MeshStandardMaterial.
 * Displaces vertices along outward local `objectNormal` BEFORE skinning (`#include <begin_vertex>`).
 */
export function installBulgeShaderOnMaterial(
  mat: THREE.MeshStandardMaterial,
): BulgeUniformHandle {
  if (mat.userData.bulgeUniform) {
    return mat.userData.bulgeUniform as BulgeUniformHandle;
  }

  const bulgeUniform: BulgeUniformHandle = { value: 0 };
  mat.userData.bulgeUniform = bulgeUniform;
  mat.customProgramCacheKey = () => 'muscle_lens_volume_bulge_v1';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBulge = bulgeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aBellyWeight;
uniform float uBulge;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed += objectNormal * (uBulge * aBellyWeight);`,
      );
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
