import * as THREE from 'three';
import type { ContractionType, MuscleRole, Vec3Tuple } from '../types/anatomy';
import {
  getRestWorldPosition,
  type BoneName,
  type SkeletonBoneMap,
} from './ikController';
import { MUSCLE_ANCHORS } from './stretchCalculator';

/**
 * Per-muscle bulge sensitivity factor:
 * - Fusiform / thick limb & glute muscles peak prominently (1.0 - 1.25x)
 * - Broad flat sheet muscles (lats, pecs, abs, traps) thicken subtly (0.55 - 0.8x) to stay flush on ribcage
 */
export const MUSCLE_BULGE_SCALE: Record<string, number> = {
  biceps_brachii: 1.25,
  brachialis: 1.05,
  triceps_brachii: 1.15,
  forearm_flexors: 0.9,
  forearm_extensors: 0.9,
  deltoid_anterior: 1.05,
  deltoid_lateral: 1.1,
  deltoid_posterior: 1.0,
  rotator_cuff: 0.7,
  pectoralis_major: 0.82,
  serratus_anterior: 0.55,
  latissimus_dorsi: 0.65,
  teres_major: 0.95,
  trapezius_upper: 0.85,
  trapezius_mid_lower: 0.65,
  erector_spinae: 0.78,
  rectus_abdominis: 0.65,
  obliques: 0.58,
  transversus_abdominis: 0.5,
  gluteus_maximus: 1.18,
  gluteus_medius: 0.95,
  quadriceps: 1.2,
  hamstrings: 1.12,
  adductors: 0.9,
  calves: 1.22,
};

export const MIN_BULGE_METERS = -0.0075;
export const MAX_BULGE_METERS = 0.0155;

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
 * Compute and attach per-vertex `aBellyWeight` (Float32Array in [0, 1]) on a muscle BufferGeometry.
 * Tendon ends near origin & insertion evaluate to 0.0 (locked flush to bone, zero detachment),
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
 * Displaces vertices along local `objectNormal` BEFORE skinning (`#include <begin_vertex>`),
 * so contraction bulge & stretching thinning transform cleanly with all 14 bones at 60 FPS.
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
  strain: number; // < 0 shortened, > 0 stretched
  activationWeight: number; // 0..100
  role: MuscleRole | null;
  contractionType: ContractionType;
  bulgeIntensity: number; // 0..1.8 (user slider)
}

/**
 * Physically inspired Hill-type muscle radial displacement:
 * 1) Volume preservation (Poisson effect): shortening (-strain) swells the belly, lengthening (+strain) thins it.
 * 2) Active contractile tension ("pump/peak"): active agonists swell more firmly during concentric & isometric force.
 */
export function computeMuscleBulgeMeters(params: ComputeBulgeParams): number {
  const { muscleId, strain, activationWeight, role, contractionType, bulgeIntensity } = params;
  if (bulgeIntensity <= 0.001) return 0;

  const muscleScale = MUSCLE_BULGE_SCALE[muscleId] ?? 0.9;

  // 1. Geometric volume preservation: constant volume implies radial strain ≈ -0.5 * longitudinal strain
  const clampedStrain = THREE.MathUtils.clamp(strain, -0.45, 0.55);
  const poissonBulge = -clampedStrain * 0.026;

  // 2. Active contractile belly peaking
  let activeBulge = 0;
  if (activationWeight > 0 && role) {
    const normWeight = Math.min(1, activationWeight / 45);
    const roleGain = role === 'primary' ? 1.15 : role === 'synergist' ? 0.72 : 0.42;
    const phaseGain =
      contractionType === 'concentric' ? 1.25 : contractionType === 'isometric' ? 0.92 : 0.62;
    activeBulge = normWeight * roleGain * phaseGain * 0.0095;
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

/**
 * Resolve live world-space Origin -> Insertion segments for a given muscle ID (both L & R sides)
 * so 3D Line of Pull overlays show exact skeletal leverage & shortening direction.
 */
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
