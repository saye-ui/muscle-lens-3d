import * as THREE from 'three';
import { MUSCLE_BY_ID, ROLE_SPECS } from '../data/catalog';
import type { ContractionType, ExerciseDefinition, ExerciseMuscleActivation } from '../types/anatomy';
import type { IndexedAnatomyScene } from './meshValidator';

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
}

const BONE_COLOR = new THREE.Color('#e6edf7');
const BONE_EMISSIVE = new THREE.Color('#1e293b');
const INACTIVE_COLOR = new THREE.Color('#64748b');
const INACTIVE_FOCUSED_COLOR = new THREE.Color('#94a3b8');
const INACTIVE_EMISSIVE = new THREE.Color('#000000');
const INACTIVE_FOCUSED_EMISSIVE = new THREE.Color('#334155');
const PEELED_GHOST_COLOR = new THREE.Color('#475569');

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
    contractionType,
    hoveredMuscleId,
    selectedMuscleId,
    showSkeleton,
    boneOpacity = 0.55,
    hideInactiveMuscles,
    peelSuperficial,
    inactiveOpacity,
    pulseFactor,
  } = params;

  const activeById = new Map<string, ExerciseMuscleActivation>();
  for (const activation of exercise.muscles) {
    activeById.set(activation.muscleId, activation);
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

  // 2. Indexed anatomical muscles (peeled ghost vs active heatmap vs translucent inactive)
  for (const [muscleId, meshes] of indexed.muscleMeshesById.entries()) {
    const muscleDef = MUSCLE_BY_ID[muscleId];
    const isSuperficial = muscleDef?.layer === 'superficial';
    const activation = activeById.get(muscleId);
    const isFocused = hoveredMuscleId === muscleId || selectedMuscleId === muscleId;

    for (const mesh of meshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;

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

      if (activation) {
        const palette = ROLE_COLORS[activation.role];
        mesh.visible = true;
        mesh.renderOrder = RENDER_ORDER.ACTIVE_MUSCLE;
        mesh.userData.raycastDisabled = false;
        mat.color.copy(palette.color);
        mat.emissive.copy(palette.emissive);
        mat.roughness = 0.36;
        mat.metalness = 0.1;

        if (isFocused) {
          mat.emissiveIntensity = 0.92;
        } else if (activation.role === 'primary') {
          const phaseBoost = contractionType === 'concentric' ? 0.38 : 0.16;
          mat.emissiveIntensity = 0.36 + pulseFactor * phaseBoost;
        } else if (activation.role === 'synergist') {
          mat.emissiveIntensity = 0.28;
        } else {
          mat.emissiveIntensity = 0.26;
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
        const opacity = isFocused ? Math.max(0.48, inactiveOpacity) : inactiveOpacity;
        applyTransparency(mat, true, opacity, false);
      }
    }
  }

  // 3. Unmatched background meshes (strictly translucent gray background layer)
  for (const mesh of indexed.unmatchedMeshes) {
    mesh.visible = !hideInactiveMuscles;
    mesh.renderOrder = RENDER_ORDER.TRANSPARENT_MUSCLE;
    mesh.userData.raycastDisabled = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.color.copy(INACTIVE_COLOR);
    mat.emissive.copy(INACTIVE_EMISSIVE);
    mat.emissiveIntensity = 0;
    applyTransparency(mat, true, peelSuperficial ? PEELED_GHOST_OPACITY : inactiveOpacity, false);
  }
}
