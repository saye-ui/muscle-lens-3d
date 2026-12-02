import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  indexAndValidateScene,
  isBoneMeshName,
  parseMuscleIdFromMeshName,
} from '../src/engine/meshValidator';

describe('meshValidator', () => {
  const known = ['pectoralis_major', 'quadriceps', 'biceps_brachii'];
  const knownSet = new Set(known);

  it('recognizes bone_ prefix and _l/_r canonical muscle names', () => {
    expect(isBoneMeshName('bone_femur_l')).toBe(true);
    expect(isBoneMeshName('BONE_skull')).toBe(true);
    expect(isBoneMeshName('quadriceps_l')).toBe(false);

    expect(parseMuscleIdFromMeshName('pectoralis_major_l', knownSet)).toBe('pectoralis_major');
    expect(parseMuscleIdFromMeshName('quadriceps_r', knownSet)).toBe('quadriceps');
    expect(parseMuscleIdFromMeshName('bone_femur_l', knownSet)).toBeNull();
    expect(parseMuscleIdFromMeshName('unknown_blob', knownSet)).toBeNull();
  });

  it('indexes known muscles, bones, and warns on unmatched or missing meshes', () => {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);

    const pecL = new THREE.Mesh(geom);
    pecL.name = 'pectoralis_major_l';
    const pecR = new THREE.Mesh(geom);
    pecR.name = 'pectoralis_major_r';
    const bone = new THREE.Mesh(geom);
    bone.name = 'bone_ribcage';
    const stray = new THREE.Mesh(geom);
    stray.name = 'stray_skin_mesh';

    root.add(pecL, pecR, bone, stray);

    const warn = vi.fn();
    const indexed = indexAndValidateScene(root, known, { warn });

    expect(indexed.muscleMeshesById.get('pectoralis_major')).toHaveLength(2);
    expect(pecL.userData.muscleId).toBe('pectoralis_major');
    expect(indexed.boneMeshes).toHaveLength(1);
    expect(indexed.unmatchedMeshes).toHaveLength(1);
    expect(indexed.report.matchedMuscleIds).toEqual(['pectoralis_major']);
    expect(indexed.report.missingMuscleIds).toEqual(['biceps_brachii', 'quadriceps']);
    expect(indexed.report.unmatchedMeshNames).toEqual(['stray_skin_mesh']);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
