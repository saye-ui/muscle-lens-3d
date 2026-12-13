import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getExerciseById, MUSCLES } from '../src/data/catalog';
import { indexAndValidateScene } from '../src/engine/meshValidator';
import {
  PEELED_GHOST_OPACITY,
  RENDER_ORDER,
  syncAnatomyMaterials,
} from '../src/engine/materialController';

describe('materialController', () => {
  function buildMockScene() {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);

    const quad = new THREE.Mesh(geom);
    quad.name = 'quadriceps_l'; // superficial
    const pec = new THREE.Mesh(geom);
    pec.name = 'pectoralis_major_l'; // superficial
    const rotator = new THREE.Mesh(geom);
    rotator.name = 'rotator_cuff_l'; // deep
    const adductor = new THREE.Mesh(geom);
    adductor.name = 'adductors_l'; // deep
    const bone = new THREE.Mesh(geom);
    bone.name = 'bone_femur_l';
    const stray = new THREE.Mesh(geom);
    stray.name = 'misc_background';

    root.add(quad, pec, rotator, adductor, bone, stray);
    const indexed = indexAndValidateScene(
      root,
      MUSCLES.map((m) => m.id),
      { warn: () => {} },
    );
    return { indexed, quad, pec, rotator, adductor, bone, stray };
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
      peelSuperficial: false,
      inactiveOpacity: 0.18,
      pulseFactor: 0.8,
    });

    const quadMat = quad.material as THREE.MeshStandardMaterial;
    const pecMat = pec.material as THREE.MeshStandardMaterial;
    const strayMat = stray.material as THREE.MeshStandardMaterial;

    expect(quad.visible).toBe(true);
    expect(quad.renderOrder).toBe(RENDER_ORDER.ACTIVE_MUSCLE);
    expect(quad.userData.raycastDisabled).toBe(false);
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
    const boneMat = bone.material as THREE.MeshStandardMaterial;
    expect(boneMat.transparent).toBe(true);
    expect(boneMat.depthWrite).toBe(false);
    expect(boneMat.opacity).toBeCloseTo(0.55);
  });

  it('peels superficial muscles to 6% ghost with raycast passthrough while highlighting deep muscles', () => {
    const { indexed, quad, pec, adductor, rotator } = buildMockScene();
    const squat = getExerciseById('barbell_back_squat');

    syncAnatomyMaterials(indexed, {
      exercise: squat,
      contractionType: 'concentric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: true,
      hideInactiveMuscles: false,
      peelSuperficial: true,
      inactiveOpacity: 0.18,
      pulseFactor: 0.5,
    });

    const quadMat = quad.material as THREE.MeshStandardMaterial;
    const pecMat = pec.material as THREE.MeshStandardMaterial;
    const adductorMat = adductor.material as THREE.MeshStandardMaterial;
    const rotatorMat = rotator.material as THREE.MeshStandardMaterial;

    // Superficial muscles (even active quad!) fade into 6% ghost & disable raycast
    expect(quad.visible).toBe(true);
    expect(quad.renderOrder).toBe(RENDER_ORDER.PEELED_GHOST);
    expect(quad.userData.raycastDisabled).toBe(true);
    expect(quadMat.transparent).toBe(true);
    expect(quadMat.depthWrite).toBe(false);
    expect(quadMat.opacity).toBeCloseTo(PEELED_GHOST_OPACITY);

    expect(pec.userData.raycastDisabled).toBe(true);
    expect(pecMat.opacity).toBeCloseTo(PEELED_GHOST_OPACITY);

    // Active deep muscle (adductors in squat) remains fully opaque & pickable
    expect(adductor.visible).toBe(true);
    expect(adductor.renderOrder).toBe(RENDER_ORDER.ACTIVE_MUSCLE);
    expect(adductor.userData.raycastDisabled).toBe(false);
    expect(adductorMat.transparent).toBe(false);
    expect(adductorMat.color.getHexString()).toBe('f59e0b');

    // Inactive deep muscle remains translucent & pickable
    expect(rotator.visible).toBe(true);
    expect(rotator.userData.raycastDisabled).toBe(false);
    expect(rotatorMat.opacity).toBeCloseTo(0.18);
  });

  it('hides inactive muscles and skeleton independently when toggled off', () => {
    const { indexed, quad, pec, rotator, bone, stray } = buildMockScene();
    const squat = getExerciseById('barbell_back_squat');

    syncAnatomyMaterials(indexed, {
      exercise: squat,
      contractionType: 'eccentric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: false,
      hideInactiveMuscles: true,
      peelSuperficial: false,
      inactiveOpacity: 0.25,
      pulseFactor: 0.2,
    });

    expect(quad.visible).toBe(true);
    expect(pec.visible).toBe(false);
    expect(rotator.visible).toBe(false);
    expect(stray.visible).toBe(false);
    expect(bone.visible).toBe(false);
  });

  it('colors stretched muscles cyan-blue, shortened muscles warm-orange, and neutral muscles translucent in stretch view', () => {
    const { indexed, quad, pec, adductor } = buildMockScene();
    const squat = getExerciseById('barbell_back_squat');

    syncAnatomyMaterials(indexed, {
      exercise: squat,
      contractionType: 'isometric',
      hoveredMuscleId: null,
      selectedMuscleId: null,
      showSkeleton: true,
      hideInactiveMuscles: false,
      peelSuperficial: false,
      inactiveOpacity: 0.18,
      pulseFactor: 0.5,
      analysisViewMode: 'stretch',
      liveStretches: [
        {
          muscleId: 'quadriceps',
          side: 'l',
          strain: 0.18,
          status: 'stretched',
          currentLength: 0.52,
          restLength: 0.44,
        },
        {
          muscleId: 'pectoralis_major',
          side: 'l',
          strain: -0.14,
          status: 'shortened',
          currentLength: 0.19,
          restLength: 0.22,
        },
        {
          muscleId: 'adductors',
          side: 'l',
          strain: 0.01,
          status: 'neutral',
          currentLength: 0.31,
          restLength: 0.307,
        },
      ],
    });

    const quadMat = quad.material as THREE.MeshStandardMaterial;
    const pecMat = pec.material as THREE.MeshStandardMaterial;
    const addMat = adductor.material as THREE.MeshStandardMaterial;

    expect(quadMat.color.getHexString()).toBe('0ea5e9');
    expect(quadMat.transparent).toBe(false);
    expect(pecMat.color.getHexString()).toBe('f97316');
    expect(pecMat.transparent).toBe(false);
    expect(addMat.transparent).toBe(true);
    expect(addMat.depthWrite).toBe(false);
  });
});
