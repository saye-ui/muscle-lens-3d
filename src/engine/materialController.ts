import * as THREE from 'three';
import { MUSCLE_BY_ID, ROLE_SPECS } from '../data/catalog';
import type {
  AnalysisViewMode,
  ContractionType,
  ExerciseDefinition,
  LiveMuscleActivation,
  LiveMuscleStretch,
  MuscleRole,
} from '../types/anatomy';
import type { IndexedAnatomyScene } from './meshValidator';
import { computeMuscleBulgeMeters, type BulgeUniformHandle } from './muscleDeformer';

export interface MaterialSyncParams {
  exercise: ExerciseDefinition;
  contractionType: ContractionType;
  hoveredMuscleId: string | null;
  selectedMuscleId: string | null;
  showSkeleton: boolean;
  boneOpacity?: number;
  hideInactiveMuscles: boolean;
  peelSuperficial: boolean;
  inactiveOpacity: number;
  pulseFactor: number;
  effortFactor?: number;
  deltaSec?: number;
  bulgeIntensity?: number;
  analysisViewMode?: AnalysisViewMode;
  liveActivations?: LiveMuscleActivation[];
  liveStretches?: LiveMuscleStretch[];
}

const BONE_COLOR = new THREE.Color('#e6edf7');
const BONE_EMISSIVE = new THREE.Color('#1e293b');
const INACTIVE_COLOR = new THREE.Color('#64748b');
const INACTIVE_FOCUSED_COLOR = new THREE.Color('#94a3b8');
const INACTIVE_EMISSIVE = new THREE.Color('#000000');
const INACTIVE_FOCUSED_EMISSIVE = new THREE.Color('#334155');
const PEELED_GHOST_COLOR = new THREE.Color('#475569');

// Stretch / Shorten view palette (Cyan-Blue stretched vs Warm-Orange shortened)
const STRETCH_COLOR = new THREE.Color('#0ea5e9');
const STRETCH_EMISSIVE = new THREE.Color('#0284c7');
const SHORTEN_COLOR = new THREE.Color('#f97316');
const SHORTEN_EMISSIVE = new THREE.Color('#c2410c');

export const PEELED_GHOST_OPACITY = 0.06;

const ROLE_COLORS = {
  primary: {
    color: new THREE.Color(ROLE_SPECS.primary.colorHex),
    emissive: new THREE.Color(ROLE_SPECS.primary.emissiveHex),
  },
  synergist: {
    color: new THREE.Color(ROLE_SPECS.synergist.colorHex),
    emissive: new THREE.Color(ROLE_SPECS.synergist.emissiveHex),
  },
  stabilizer: {
    color: new THREE.Color(ROLE_SPECS.stabilizer.colorHex),
    emissive: new THREE.Color(ROLE_SPECS.stabilizer.emissiveHex),
  },
} as const;

export const RENDER_ORDER = {
  BONE: 1,
  ACTIVE_MUSCLE: 2,
  TRANSPARENT_MUSCLE: 3,
  PEELED_GHOST: 4,
} as const;

function applyTransparency(
  mat: THREE.MeshStandardMaterial,
  transparent: boolean,
  opacity: number,
  depthWrite: boolean,
): void {
  if (mat.transparent !== transparent) {
    mat.transparent = transparent;
    mat.needsUpdate = true;
  }
  mat.opacity = opacity;
  mat.depthWrite = depthWrite;
}

export function syncAnatomyMaterials(
  indexed: IndexedAnatomyScene,
  params: MaterialSyncParams,
): void {
  const {
    exercise,
    hoveredMuscleId,
    selectedMuscleId,
    showSkeleton,
    boneOpacity = 0.55,
    hideInactiveMuscles,
    peelSuperficial,
    inactiveOpacity,
    pulseFactor,
    effortFactor,
    deltaSec,
    bulgeIntensity = 1.0,
    analysisViewMode = 'activation',
    liveActivations,
    liveStretches,
  } = params;

  const smoothEffort = effortFactor ?? pulseFactor;
  const bulgeSmoothing =
    deltaSec !== undefined ? 1 - Math.exp(-Math.min(deltaSec, 0.05) * 12) : 1;

  const activeById = new Map<string, { role: MuscleRole; weight: number }>();
  if (liveActivations && liveActivations.length > 0) {
    for (const item of liveActivations) {
      activeById.set(item.muscleId, { role: item.role, weight: item.weight });
    }
  } else {
    for (const activation of exercise.muscles) {
      activeById.set(activation.muscleId, {
        role: activation.role,
        weight: activation.weight,
      });
    }
  }

  const stretchById = new Map<string, LiveMuscleStretch>();
  if (liveStretches) {
    for (const item of liveStretches) {
      stretchById.set(item.muscleId, item);
    }
  }

  // 1. Skeleton layer (matte white, supports adjustable X-ray translucency)
  const clampedBoneOpacity = Math.max(0.08, Math.min(1.0, boneOpacity));
  const boneIsTranslucent = clampedBoneOpacity < 0.99;
  for (const boneMesh of indexed.boneMeshes) {
    boneMesh.visible = showSkeleton;
    boneMesh.renderOrder = RENDER_ORDER.BONE;
    boneMesh.userData.raycastDisabled = false;
    const mat = boneMesh.material as THREE.MeshStandardMaterial;
    mat.color.copy(BONE_COLOR);
    mat.emissive.copy(BONE_EMISSIVE);
    mat.emissiveIntensity = boneIsTranslucent ? 0.16 : 0.12;
    mat.roughness = 0.56;
    mat.metalness = 0.06;
    applyTransparency(mat, boneIsTranslucent, clampedBoneOpacity, !boneIsTranslucent);
  }

  // 2. Indexed anatomical muscles (peeled ghost vs stretch view vs activation heatmap vs inactive)
  for (const [muscleId, meshes] of indexed.muscleMeshesById.entries()) {
    const muscleDef = MUSCLE_BY_ID[muscleId];
    const isSuperficial = muscleDef?.layer === 'superficial';
    const activation = activeById.get(muscleId);
    const stretch = stretchById.get(muscleId);
    const isFocused = hoveredMuscleId === muscleId || selectedMuscleId === muscleId;

    const targetBulge = computeMuscleBulgeMeters({
      muscleId,
      strain: stretch?.strain ?? 0,
      activationWeight: activation?.weight ?? 0,
      role: activation?.role ?? null,
      effortFactor: smoothEffort,
      bulgeIntensity,
    });

    for (const mesh of meshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const bulgeUniform = mat.userData.bulgeUniform as BulgeUniformHandle | undefined;
      let currentBulge = targetBulge;
      if (bulgeUniform) {
        bulgeUniform.value += (targetBulge - bulgeUniform.value) * bulgeSmoothing;
        currentBulge = bulgeUniform.value;
      }
      const tautBonus = Math.max(0, currentBulge / 0.01) * 0.11;

      // Superficial peel mode: fade superficial muscles into a 6% ghost silhouette & allow raycast passthrough
      if (peelSuperficial && isSuperficial) {
        mesh.visible = true;
        mesh.renderOrder = RENDER_ORDER.PEELED_GHOST;
        mesh.userData.raycastDisabled = true;
        mat.color.copy(PEELED_GHOST_COLOR);
        mat.emissive.copy(INACTIVE_EMISSIVE);
        mat.emissiveIntensity = 0;
        mat.roughness = 0.65;
        mat.metalness = 0.02;
        applyTransparency(mat, true, PEELED_GHOST_OPACITY, false);
        continue;
      }

      // Stretch / Shortening View Mode
      if (analysisViewMode === 'stretch') {
        if (stretch && stretch.status !== 'neutral') {
          const isStretched = stretch.status === 'stretched';
          const intensity = Math.min(1, Math.max(0.25, Math.abs(stretch.strain) / 0.28));
          mesh.visible = true;
          mesh.renderOrder = RENDER_ORDER.ACTIVE_MUSCLE;
          mesh.userData.raycastDisabled = false;
          mat.color.copy(isStretched ? STRETCH_COLOR : SHORTEN_COLOR);
          mat.emissive.copy(isStretched ? STRETCH_EMISSIVE : SHORTEN_EMISSIVE);
          mat.emissiveIntensity = isFocused ? 0.95 : 0.2 + intensity * 0.58;
          mat.roughness = Math.max(0.26, 0.38 - tautBonus);
          mat.metalness = 0.08;
          applyTransparency(mat, false, 1.0, true);
        } else if (hideInactiveMuscles) {
          mesh.visible = false;
          mesh.userData.raycastDisabled = true;
        } else {
          mesh.visible = true;
          mesh.renderOrder = RENDER_ORDER.TRANSPARENT_MUSCLE;
          mesh.userData.raycastDisabled = false;
          mat.color.copy(isFocused ? INACTIVE_FOCUSED_COLOR : INACTIVE_COLOR);
          mat.emissive.copy(isFocused ? INACTIVE_FOCUSED_EMISSIVE : INACTIVE_EMISSIVE);
          mat.emissiveIntensity = isFocused ? 0.35 : 0;
          mat.roughness = 0.5;
          mat.metalness = 0.05;
          const opacity = isFocused ? Math.max(inactiveOpacity, 0.36) : inactiveOpacity;
          applyTransparency(mat, true, opacity, false);
        }
        continue;
      }

      // Activation Heatmap View Mode
      if (activation) {
        const palette = ROLE_COLORS[activation.role];
        mesh.visible = true;
        mesh.renderOrder = RENDER_ORDER.ACTIVE_MUSCLE;
        mesh.userData.raycastDisabled = false;
        mat.color.copy(palette.color);
        mat.emissive.copy(palette.emissive);
        // Contracting muscles tighten subtly under studio rim lighting
        mat.roughness = Math.max(0.26, 0.38 - tautBonus);
        mat.metalness = 0.1 + tautBonus * 0.25;

        const weightIntensity = Math.min(1, activation.weight / 40);
        if (isFocused) {
          mat.emissiveIntensity = 0.92;
        } else if (activation.role === 'primary') {
          // 100% continuous emissive intensity driven by smoothEffort (zero step jump at phase 0.5)
          mat.emissiveIntensity = 0.28 + weightIntensity * 0.12 + smoothEffort * 0.34;
        } else if (activation.role === 'synergist') {
          mat.emissiveIntensity = 0.22 + weightIntensity * 0.15 + smoothEffort * 0.1;
        } else {
          mat.emissiveIntensity = 0.2 + weightIntensity * 0.12;
        }

        applyTransparency(mat, false, 1.0, true);
      } else if (hideInactiveMuscles) {
        mesh.visible = false;
        mesh.userData.raycastDisabled = true;
      } else {
        mesh.visible = true;
        mesh.renderOrder = RENDER_ORDER.TRANSPARENT_MUSCLE;
        mesh.userData.raycastDisabled = false;
        mat.color.copy(isFocused ? INACTIVE_FOCUSED_COLOR : INACTIVE_COLOR);
        mat.emissive.copy(isFocused ? INACTIVE_FOCUSED_EMISSIVE : INACTIVE_EMISSIVE);
        mat.emissiveIntensity = isFocused ? 0.35 : 0;
        mat.roughness = 0.5;
        mat.metalness = 0.05;
        const opacity = isFocused ? Math.max(inactiveOpacity, 0.36) : inactiveOpacity;
        applyTransparency(mat, true, opacity, false);
      }
    }
  }

  // 3. Unmatched non-bone fallback meshes stay ghosted
  for (const unmatchedMesh of indexed.unmatchedMeshes) {
    unmatchedMesh.visible = !hideInactiveMuscles;
    unmatchedMesh.renderOrder = RENDER_ORDER.TRANSPARENT_MUSCLE;
    unmatchedMesh.userData.raycastDisabled = true;
    const mat = unmatchedMesh.material as THREE.MeshStandardMaterial;
    mat.color.copy(INACTIVE_COLOR);
    mat.emissive.copy(INACTIVE_EMISSIVE);
    mat.emissiveIntensity = 0;
    applyTransparency(mat, true, Math.min(inactiveOpacity, 0.12), false);
  }
}
