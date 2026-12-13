import { installSecondaryJoints } from './ikController';
import * as THREE from 'three';
import type { MeshValidationReport } from '../types/anatomy';
import {
  attachMuscleBellyAttribute,
  ensureOutwardNormals,
  installBulgeShaderOnMaterial,
} from './muscleDeformer';

export interface IndexedAnatomyScene {
  muscleMeshesById: Map<string, THREE.Mesh[]>;
  allMuscleMeshes: THREE.Mesh[];
  boneMeshes: THREE.Mesh[];
  unmatchedMeshes: THREE.Mesh[];
  report: MeshValidationReport;
}

const SIDE_SUFFIX_PATTERN = /_(l|r)$/i;

export function isBoneMeshName(meshName: string): boolean {
  return meshName.trim().toLowerCase().startsWith('bone_');
}

export function parseMuscleIdFromMeshName(
  meshName: string,
  knownMuscleIds: ReadonlySet<string>,
): string | null {
  const normalized = meshName.trim().toLowerCase();
  if (!normalized || isBoneMeshName(normalized)) {
    return null;
  }

  const stripped = normalized.replace(SIDE_SUFFIX_PATTERN, '');
  if (knownMuscleIds.has(stripped)) {
    return stripped;
  }

  if (knownMuscleIds.has(normalized)) {
    return normalized;
  }

  return null;
}

export function indexAndValidateScene(
  root: THREE.Object3D,
  knownMuscleIds: readonly string[],
  logger: Pick<Console, 'warn'> = console,
): IndexedAnatomyScene {
  const knownSet = new Set(knownMuscleIds.map((id) => id.toLowerCase()));
  const muscleMeshesById = new Map<string, THREE.Mesh[]>();
  const allMuscleMeshes: THREE.Mesh[] = [];
  const boneMeshes: THREE.Mesh[] = [];
  const unmatchedMeshes: THREE.Mesh[] = [];
  const unmatchedMeshNames: string[] = [];

  let totalMeshCount = 0;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    totalMeshCount += 1;

    obj.castShadow = true;
    obj.receiveShadow = true;

    // Prevent SkinnedMesh bounds culling flicker during wide-range rigged animations (e.g. Z-Anatomy GLB)
    if (obj instanceof THREE.SkinnedMesh) {
      obj.frustumCulled = false;
    }

    // Isolate MeshStandardMaterial per mesh so per-muscle heatmap/transparency updates never leak.
    const mat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.44,
      metalness: 0.08,
    });
    obj.material = mat;

    const name = obj.name || obj.parent?.name || '';

    if (isBoneMeshName(name)) {
      ensureOutwardNormals(obj);
      obj.userData.anatomyKind = 'bone';
      obj.userData.raycastDisabled = false;
      delete obj.userData.muscleId;
      boneMeshes.push(obj);
      return;
    }

    const muscleId = parseMuscleIdFromMeshName(name, knownSet);
    if (muscleId) {
      const side: 'l' | 'r' = name.trim().toLowerCase().endsWith('_r') ? 'r' : 'l';
      attachMuscleBellyAttribute(obj, muscleId, side);
      installBulgeShaderOnMaterial(mat, obj.userData.deltoidDome);

      obj.userData.anatomyKind = 'muscle';
      obj.userData.muscleId = muscleId;
      obj.userData.muscleSide = side;
      obj.userData.raycastDisabled = false;
      const list = muscleMeshesById.get(muscleId);
      if (list) {
        list.push(obj);
      } else {
        muscleMeshesById.set(muscleId, [obj]);
      }
      allMuscleMeshes.push(obj);
      return;
    }

    obj.userData.anatomyKind = 'unmatched';
    obj.userData.raycastDisabled = true;
    delete obj.userData.muscleId;
    unmatchedMeshes.push(obj);
    unmatchedMeshNames.push(name || '(unnamed_mesh)');
  });

  // Apply secondary influences after smoothing the original imported weights.
  installSecondaryJoints(root);
  const matchedMuscleIds = Array.from(muscleMeshesById.keys()).sort();
  const missingMuscleIds = knownMuscleIds
    .filter((id) => !muscleMeshesById.has(id.toLowerCase()))
    .sort();

  if (unmatchedMeshNames.length > 0) {
    logger.warn(
      `[MuscleLens 3D] 检测到 ${unmatchedMeshNames.length} 个未命中 muscles.json 的网格，已统一归入背景灰层：`,
      unmatchedMeshNames,
    );
  }

  if (missingMuscleIds.length > 0) {
    logger.warn(
      `[MuscleLens 3D] 当前 3D 模型缺失 ${missingMuscleIds.length} 组标准肌群网格：`,
      missingMuscleIds,
    );
  }

  return {
    muscleMeshesById,
    allMuscleMeshes,
    boneMeshes,
    unmatchedMeshes,
    report: {
      matchedMuscleIds,
      missingMuscleIds,
      boneMeshCount: boneMeshes.length,
      unmatchedMeshNames,
      totalMeshCount,
    },
  };
}
