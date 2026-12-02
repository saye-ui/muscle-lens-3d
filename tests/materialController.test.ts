import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getExerciseById, MUSCLES } from '../src/data/catalog';
import { indexAndValidateScene } from '../src/engine/meshValidator';
import { RENDER_ORDER, syncAnatomyMaterials } from '../src/engine/materialController';

describe('materialController', () => {
  function buildMockScene() {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);

    const quad = new THREE.Mesh(geom);
    quad.name = 'quadriceps_l';
    const pec = new THREE.Mesh(geom);
    pec.name = 'pectoralis_major_l';
    const bone = new THREE.Mesh(geom);
    bone.name = 'bone_femur_l';
    const stray = new THREE.Mesh(geom);
    stray.name = 'misc_background';

    root.add(quad, pec, bone, stray);
    const indexed = indexAndValidateScene(
      root,
      MUSCLES.map((m) => m.id),
      { warn: () => {} },
    );
    return { indexed, quad, pec, bone, stray };
  }

  it('applies opaque heatmap to active muscles and depthWrite=false translucency to inactive muscles', () => {
    const { indexed, quad, pec, bone, stray } = buildMockScene();
    const squat = getExerciseById('barbell_back_squat');

    syncAnatomyMaterials(indexed, {
      exercise: squat,
      contractionType: 'concentric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: true,
      hideInactiveMuscles: false,
      inactiveOpacity: 0.18,
      pulseFactor: 0.8,
    });

    const quadMat = quad.material as THREE.MeshStandardMaterial;
    const pecMat = pec.material as THREE.MeshStandardMaterial;
    const strayMat = stray.material as THREE.MeshStandardMaterial;

    expect(quad.visible).toBe(true);
    expect(quad.renderOrder).toBe(RENDER_ORDER.ACTIVE_MUSCLE);
    expect(quadMat.transparent).toBe(false);
    expect(quadMat.depthWrite).toBe(true);
    expect(quadMat.color.getHexString()).toBe('ef4444');

    expect(pec.visible).toBe(true);
    expect(pec.renderOrder).toBe(RENDER_ORDER.TRANSPARENT_MUSCLE);
    expect(pecMat.transparent).toBe(true);
    expect(pecMat.depthWrite).toBe(false);
    expect(pecMat.opacity).toBeCloseTo(0.18);

    expect(strayMat.transparent).toBe(true);
    expect(strayMat.depthWrite).toBe(false);

    expect(bone.visible).toBe(true);
    expect(bone.renderOrder).toBe(RENDER_ORDER.BONE);
  });

  it('hides inactive muscles and skeleton independently when toggled off', () => {
    const { indexed, quad, pec, bone, stray } = buildMockScene();
    const squat = getExerciseById('barbell_back_squat');

    syncAnatomyMaterials(indexed, {
      exercise: squat,
      contractionType: 'eccentric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: false,
      hideInactiveMuscles: true,
      inactiveOpacity: 0.25,
      pulseFactor: 0.2,
    });

    expect(quad.visible).toBe(true);
    expect(pec.visible).toBe(false);
    expect(stray.visible).toBe(false);
    expect(bone.visible).toBe(false);
  });
});
