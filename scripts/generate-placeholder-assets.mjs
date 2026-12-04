import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(ROOT_DIR, 'public', 'models');
const ANIMATIONS_DIR = path.join(MODELS_DIR, 'animations');
const DRACO_OUT_DIR = path.join(ROOT_DIR, 'public', 'draco');
const DRACO_SRC_DIR = path.join(ROOT_DIR, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');

const BONE_ORDER = [
  'RigRoot',
  'Hips',
  'Spine',
  'Neck',
  'LeftArm',
  'LeftForeArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
];

const BONE_BASE_POSITIONS = {
  RigRoot: [0, 0, 0],
  Hips: [0, 0.96, 0],
  Spine: [0, 0.08, 0],
  Neck: [0, 0.50, 0],
  LeftArm: [0.215, 0.44, 0],
  LeftForeArm: [0, -0.29, 0],
  RightArm: [-0.215, 0.44, 0],
  RightForeArm: [0, -0.29, 0],
  LeftUpLeg: [0.105, -0.04, 0],
  LeftLeg: [0, -0.44, 0],
  LeftFoot: [0, -0.43, 0],
  RightUpLeg: [-0.105, -0.04, 0],
  RightLeg: [0, -0.44, 0],
  RightFoot: [0, -0.43, 0],
};

const BONE_PARENTS = {
  RigRoot: null,
  Hips: 'RigRoot',
  Spine: 'Hips',
  Neck: 'Spine',
  LeftArm: 'Spine',
  LeftForeArm: 'LeftArm',
  RightArm: 'Spine',
  RightForeArm: 'RightArm',
  LeftUpLeg: 'Hips',
  LeftLeg: 'LeftUpLeg',
  LeftFoot: 'LeftLeg',
  RightUpLeg: 'Hips',
  RightLeg: 'RightUpLeg',
  RightFoot: 'RightLeg',
};

function mergeGeometries(geometries) {
  let totalVerts = 0;
  let totalIndices = 0;

  const prepared = geometries.map((raw) => {
    const geom = raw.index ? raw.clone() : raw.clone();
    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals();
    }
    const pos = geom.getAttribute('position');
    const idx = geom.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
    return geom;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const geom of prepared) {
    const pos = geom.getAttribute('position');
    const norm = geom.getAttribute('normal');
    const idx = geom.getIndex();

    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);

      normals[(vOffset + i) * 3] = norm.getX(i);
      normals[(vOffset + i) * 3 + 1] = norm.getY(i);
      normals[(vOffset + i) * 3 + 2] = norm.getZ(i);
    }

    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }

    vOffset += pos.count;
    geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function sculptEllipsoid({
  scale = [1, 1, 1],
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  taperY = 0,
  flattenZ = 0,
  curveX = 0,
  widthSegments = 20,
  heightSegments = 14,
}) {
  const geom = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  const pos = geom.getAttribute('position');

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    if (taperY !== 0) {
      const factor = Math.max(0.32, 1 + y * taperY);
      x *= factor;
      z *= factor;
    }

    if (flattenZ !== 0 && z < 0) {
      z *= 1 - flattenZ;
    }

    if (curveX !== 0) {
      z -= curveX * x * x;
    }

    pos.setXYZ(i, x * scale[0], y * scale[1], z * scale[2]);
  }

  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(1, 1, 1),
  );
  geom.applyMatrix4(matrix);
  geom.computeVertexNormals();
  return geom;
}

function makeTransformedGeom(geom, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  );
  geom.applyMatrix4(matrix);
  geom.computeVertexNormals();
  return geom;
}

function addGeometryMesh(doc, buffer, parentNode, name, geometry, material) {
  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');
  const indexAttr = geometry.getIndex();

  const positionAccessor = doc
    .createAccessor(`${name}_pos`)
    .setType('VEC3')
    .setArray(new Float32Array(posAttr.array))
    .setBuffer(buffer);

  const normalAccessor = doc
    .createAccessor(`${name}_norm`)
    .setType('VEC3')
    .setArray(new Float32Array(normAttr.array))
    .setBuffer(buffer);

  const primitive = doc
    .createPrimitive()
    .setAttribute('POSITION', positionAccessor)
    .setAttribute('NORMAL', normalAccessor)
    .setMaterial(material);

  if (indexAttr) {
    const useUint16 = posAttr.count < 65535;
    const indexArray = useUint16
      ? new Uint16Array(indexAttr.array)
      : new Uint32Array(indexAttr.array);
    const indexAccessor = doc
      .createAccessor(`${name}_idx`)
      .setType('SCALAR')
      .setArray(indexArray)
      .setBuffer(buffer);
    primitive.setIndices(indexAccessor);
  }

  const mesh = doc.createMesh(name).addPrimitive(primitive);
  const node = doc.createNode(name).setMesh(mesh);
  parentNode.addChild(node);
  geometry.dispose();
  return node;
}

function createSkeletonNodes(doc, scene) {
  const nodes = {};
  for (const name of BONE_ORDER) {
    const node = doc.createNode(name).setTranslation(BONE_BASE_POSITIONS[name]);
    nodes[name] = node;
    const parentName = BONE_PARENTS[name];
    if (parentName) {
      nodes[parentName].addChild(node);
    } else {
      scene.addChild(node);
    }
  }
  return nodes;
}

async function buildMainModel(io) {
  const doc = new Document();
  const buffer = doc.createBuffer('main_buffer');
  const scene = doc.createScene('MuscleLensHumanoid');

  const boneMaterial = doc
    .createMaterial('BoneMaterial')
    .setBaseColorFactor([0.92, 0.94, 0.97, 1.0])
    .setRoughnessFactor(0.58)
    .setMetallicFactor(0.06);

  const muscleBaseMaterial = doc
    .createMaterial('MuscleBaseMaterial')
    .setBaseColorFactor([0.58, 0.64, 0.72, 1.0])
    .setRoughnessFactor(0.42)
    .setMetallicFactor(0.08);

  const bones = createSkeletonNodes(doc, scene);

  // --- Skeleton Meshes (strictly prefixed with bone_) ---
  addGeometryMesh(
    doc,
    buffer,
    bones.Hips,
    'bone_pelvis',
    makeTransformedGeom(new THREE.CylinderGeometry(0.14, 0.115, 0.145, 18), [0, 0, 0], [0, 0, 0], [1.16, 1, 0.74]),
    boneMaterial,
  );

  addGeometryMesh(
    doc,
    buffer,
    bones.Spine,
    'bone_spine_column',
    makeTransformedGeom(new THREE.CylinderGeometry(0.032, 0.04, 0.46, 14), [0, 0.23, -0.025]),
    boneMaterial,
  );

  addGeometryMesh(
    doc,
    buffer,
    bones.Spine,
    'bone_ribcage',
    sculptEllipsoid({ scale: [0.162, 0.205, 0.122], position: [0, 0.33, 0.005], taperY: 0.14 }),
    boneMaterial,
  );

  for (const [side, s] of [
    ['l', 1],
    ['r', -1],
  ]) {
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `bone_clavicle_${side}`,
      makeTransformedGeom(
        new THREE.CylinderGeometry(0.013, 0.013, 0.185, 10),
        [s * 0.105, 0.47, 0.052],
        [0, 0, s * (Math.PI / 2 - 0.12)],
      ),
      boneMaterial,
    );
  }

  addGeometryMesh(
    doc,
    buffer,
    bones.Neck,
    'bone_cervical_neck',
    makeTransformedGeom(new THREE.CylinderGeometry(0.026, 0.032, 0.105, 12), [0, 0.052, 0]),
    boneMaterial,
  );

  addGeometryMesh(
    doc,
    buffer,
    bones.Neck,
    'bone_skull',
    sculptEllipsoid({ scale: [0.094, 0.116, 0.104], position: [0, 0.185, 0.01], taperY: 0.12 }),
    boneMaterial,
  );

  // Arms & Legs Skeleton
  for (const [side, armKey, foreKey, legUpKey, legKey, footKey] of [
    ['l', 'LeftArm', 'LeftForeArm', 'LeftUpLeg', 'LeftLeg', 'LeftFoot'],
    ['r', 'RightArm', 'RightForeArm', 'RightUpLeg', 'RightLeg', 'RightFoot'],
  ]) {
    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `bone_shoulder_joint_${side}`,
      new THREE.SphereGeometry(0.036, 14, 12),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `bone_humerus_${side}`,
      makeTransformedGeom(new THREE.CylinderGeometry(0.021, 0.018, 0.29, 12), [0, -0.145, 0]),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[foreKey],
      `bone_elbow_joint_${side}`,
      new THREE.SphereGeometry(0.027, 14, 12),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[foreKey],
      `bone_forearm_${side}`,
      makeTransformedGeom(new THREE.CylinderGeometry(0.017, 0.013, 0.26, 12), [0, -0.13, 0]),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[foreKey],
      `bone_hand_${side}`,
      makeTransformedGeom(new THREE.BoxGeometry(0.044, 0.088, 0.026), [0, -0.295, 0]),
      boneMaterial,
    );

    addGeometryMesh(
      doc,
      buffer,
      bones[legUpKey],
      `bone_hip_joint_${side}`,
      new THREE.SphereGeometry(0.041, 14, 12),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[legUpKey],
      `bone_femur_${side}`,
      makeTransformedGeom(new THREE.CylinderGeometry(0.029, 0.023, 0.44, 12), [0, -0.22, 0]),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[legKey],
      `bone_knee_joint_${side}`,
      new THREE.SphereGeometry(0.035, 14, 12),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[legKey],
      `bone_tibia_${side}`,
      makeTransformedGeom(new THREE.CylinderGeometry(0.023, 0.017, 0.43, 12), [0, -0.215, 0]),
      boneMaterial,
    );
    addGeometryMesh(
      doc,
      buffer,
      bones[footKey],
      `bone_foot_${side}`,
      makeTransformedGeom(new THREE.BoxGeometry(0.078, 0.044, 0.185), [0, -0.022, 0.046]),
      boneMaterial,
    );
  }

  // --- 15 Canonical Surface Muscle Groups (_l / _r = 30 meshes) ---
  for (const [side, s, armKey, foreKey, legUpKey, legKey] of [
    ['l', 1, 'LeftArm', 'LeftForeArm', 'LeftUpLeg', 'LeftLeg'],
    ['r', -1, 'RightArm', 'RightForeArm', 'RightUpLeg', 'RightLeg'],
  ]) {
    // 1. pectoralis_major
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `pectoralis_major_${side}`,
      sculptEllipsoid({
        scale: [0.105, 0.086, 0.056],
        position: [s * 0.095, 0.375, 0.108],
        rotation: [0.06, s * 0.24, -s * 0.14],
        taperY: 0.12,
        flattenZ: 0.32,
        curveX: 0.15,
      }),
      muscleBaseMaterial,
    );

    // 2. rectus_abdominis (3 sculpted abdominal bellies merged per side)
    const absGeom = mergeGeometries([
      sculptEllipsoid({ scale: [0.048, 0.054, 0.042], position: [s * 0.047, 0.248, 0.108], flattenZ: 0.3 }),
      sculptEllipsoid({ scale: [0.046, 0.052, 0.042], position: [s * 0.045, 0.168, 0.106], flattenZ: 0.3 }),
      sculptEllipsoid({ scale: [0.042, 0.058, 0.040], position: [s * 0.040, 0.082, 0.100], taperY: 0.22, flattenZ: 0.3 }),
    ]);
    addGeometryMesh(doc, buffer, bones.Spine, `rectus_abdominis_${side}`, absGeom, muscleBaseMaterial);

    // 3. latissimus_dorsi
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `latissimus_dorsi_${side}`,
      sculptEllipsoid({
        scale: [0.086, 0.172, 0.056],
        position: [s * 0.126, 0.275, -0.068],
        rotation: [0.10, -s * 0.28, -s * 0.26],
        taperY: 0.32,
      }),
      muscleBaseMaterial,
    );

    // 4. trapezius_mid_lower (upper-mid + lower diamond section per side)
    const trapsGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.076, 0.105, 0.046],
        position: [s * 0.064, 0.435, -0.082],
        rotation: [0.14, 0, -s * 0.36],
        taperY: -0.18,
      }),
      sculptEllipsoid({
        scale: [0.062, 0.108, 0.040],
        position: [s * 0.044, 0.335, -0.102],
        rotation: [0.04, 0, s * 0.24],
        taperY: 0.35,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones.Spine, `trapezius_mid_lower_${side}`, trapsGeom, muscleBaseMaterial);

    // 5. erector_spinae
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `erector_spinae_${side}`,
      sculptEllipsoid({
        scale: [0.036, 0.155, 0.042],
        position: [s * 0.042, 0.145, -0.086],
        taperY: -0.08,
      }),
      muscleBaseMaterial,
    );

    // 6. gluteus_maximus
    addGeometryMesh(
      doc,
      buffer,
      bones.Hips,
      `gluteus_maximus_${side}`,
      sculptEllipsoid({
        scale: [0.098, 0.112, 0.084],
        position: [s * 0.096, -0.022, -0.086],
        rotation: [0.10, -s * 0.08, 0],
        taperY: -0.1,
      }),
      muscleBaseMaterial,
    );

    // 7, 8, 9. Deltoids (anterior, lateral, posterior)
    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `deltoid_anterior_${side}`,
      sculptEllipsoid({
        scale: [0.046, 0.072, 0.044],
        position: [s * 0.016, -0.018, 0.044],
        rotation: [-0.15, 0, 0],
        taperY: 0.26,
      }),
      muscleBaseMaterial,
    );

    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `deltoid_lateral_${side}`,
      sculptEllipsoid({
        scale: [0.046, 0.082, 0.048],
        position: [s * 0.044, -0.024, 0.0],
        rotation: [0, 0, -s * 0.18],
        taperY: 0.3,
      }),
      muscleBaseMaterial,
    );

    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `deltoid_posterior_${side}`,
      sculptEllipsoid({
        scale: [0.046, 0.070, 0.044],
        position: [s * 0.016, -0.018, -0.044],
        rotation: [0.15, 0, 0],
        taperY: 0.26,
      }),
      muscleBaseMaterial,
    );

    // 10. biceps_brachii
    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `biceps_brachii_${side}`,
      sculptEllipsoid({
        scale: [0.042, 0.114, 0.043],
        position: [s * 0.008, -0.154, 0.036],
        taperY: -0.05,
      }),
      muscleBaseMaterial,
    );

    // 11. triceps_brachii (lateral + long head sculpted together)
    const tricepsGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.034, 0.115, 0.040],
        position: [s * 0.022, -0.148, -0.032],
        taperY: 0.18,
      }),
      sculptEllipsoid({
        scale: [0.034, 0.122, 0.042],
        position: [-s * 0.006, -0.156, -0.038],
        taperY: 0.14,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones[armKey], `triceps_brachii_${side}`, tricepsGeom, muscleBaseMaterial);

    // 12. forearm_flexors
    addGeometryMesh(
      doc,
      buffer,
      bones[foreKey],
      `forearm_flexors_${side}`,
      sculptEllipsoid({
        scale: [0.038, 0.115, 0.038],
        position: [0, -0.102, 0.008],
        taperY: 0.34,
      }),
      muscleBaseMaterial,
    );

    // 13. quadriceps (rectus femoris + vastus lateralis/medialis sculpted together)
    const quadsGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.052, 0.195, 0.056],
        position: [s * 0.008, -0.205, 0.052],
        taperY: 0.16,
      }),
      sculptEllipsoid({
        scale: [0.046, 0.175, 0.050],
        position: [s * 0.048, -0.195, 0.024],
        rotation: [0, 0, -s * 0.08],
        taperY: 0.22,
      }),
      sculptEllipsoid({
        scale: [0.040, 0.120, 0.044],
        position: [-s * 0.022, -0.275, 0.036],
        taperY: -0.12,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones[legUpKey], `quadriceps_${side}`, quadsGeom, muscleBaseMaterial);

    // 14. hamstrings
    const hamsGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.044, 0.185, 0.050],
        position: [s * 0.024, -0.215, -0.044],
        taperY: 0.18,
      }),
      sculptEllipsoid({
        scale: [0.040, 0.180, 0.048],
        position: [-s * 0.018, -0.215, -0.044],
        taperY: 0.18,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones[legUpKey], `hamstrings_${side}`, hamsGeom, muscleBaseMaterial);

    // 15. calves (medial + lateral gastrocnemius & soleus)
    const calvesGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.034, 0.105, 0.042],
        position: [s * 0.018, -0.135, -0.040],
        taperY: 0.24,
      }),
      sculptEllipsoid({
        scale: [0.034, 0.105, 0.042],
        position: [-s * 0.018, -0.135, -0.040],
        taperY: 0.24,
      }),
      sculptEllipsoid({
        scale: [0.036, 0.132, 0.038],
        position: [0, -0.185, -0.028],
        taperY: 0.36,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones[legKey], `calves_${side}`, calvesGeom, muscleBaseMaterial);

    // --- 10 Phase 2 Canonical Muscle Groups (Deep & Additional Surface Layers) ---

    // 16. serratus_anterior (deep lateral ribcage slips)
    const serratusGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.028, 0.026, 0.068],
        position: [s * 0.148, 0.325, 0.028],
        rotation: [0.22, s * 0.25, -s * 0.35],
      }),
      sculptEllipsoid({
        scale: [0.028, 0.026, 0.070],
        position: [s * 0.152, 0.285, 0.022],
        rotation: [0.22, s * 0.25, -s * 0.35],
      }),
      sculptEllipsoid({
        scale: [0.026, 0.024, 0.066],
        position: [s * 0.146, 0.245, 0.018],
        rotation: [0.22, s * 0.25, -s * 0.35],
      }),
    ]);
    addGeometryMesh(doc, buffer, bones.Spine, `serratus_anterior_${side}`, serratusGeom, muscleBaseMaterial);

    // 17. rotator_cuff (deep supraspinatus + infraspinatus/teres minor on posterior scapula)
    const rotatorCuffGeom = mergeGeometries([
      sculptEllipsoid({
        scale: [0.062, 0.024, 0.032],
        position: [s * 0.132, 0.456, -0.056],
        rotation: [0, s * 0.18, -s * 0.18],
      }),
      sculptEllipsoid({
        scale: [0.066, 0.048, 0.030],
        position: [s * 0.126, 0.402, -0.074],
        rotation: [0.12, -s * 0.16, -s * 0.22],
        taperY: 0.16,
      }),
    ]);
    addGeometryMesh(doc, buffer, bones.Spine, `rotator_cuff_${side}`, rotatorCuffGeom, muscleBaseMaterial);

    // 18. brachialis (deep beneath biceps brachii on distal anterior humerus)
    addGeometryMesh(
      doc,
      buffer,
      bones[armKey],
      `brachialis_${side}`,
      sculptEllipsoid({
        scale: [0.034, 0.088, 0.032],
        position: [s * 0.016, -0.195, 0.018],
        taperY: -0.1,
      }),
      muscleBaseMaterial,
    );

    // 19. forearm_extensors (posterior-lateral forearm & brachioradialis)
    addGeometryMesh(
      doc,
      buffer,
      bones[foreKey],
      `forearm_extensors_${side}`,
      sculptEllipsoid({
        scale: [0.034, 0.118, 0.034],
        position: [s * 0.018, -0.098, -0.018],
        rotation: [0, 0, -s * 0.08],
        taperY: 0.36,
      }),
      muscleBaseMaterial,
    );

    // 20. trapezius_upper (neck-to-acromion upper trap collar)
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `trapezius_upper_${side}`,
      sculptEllipsoid({
        scale: [0.082, 0.052, 0.046],
        position: [s * 0.078, 0.488, -0.042],
        rotation: [0.16, s * 0.12, -s * 0.46],
        taperY: -0.14,
      }),
      muscleBaseMaterial,
    );

    // 21. teres_major (deep lateral scapular edge to upper humerus)
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `teres_major_${side}`,
      sculptEllipsoid({
        scale: [0.058, 0.028, 0.032],
        position: [s * 0.148, 0.362, -0.070],
        rotation: [0.08, -s * 0.24, s * 0.32],
      }),
      muscleBaseMaterial,
    );

    // 22. obliques (superficial lateral abdominal wall)
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `obliques_${side}`,
      sculptEllipsoid({
        scale: [0.046, 0.128, 0.072],
        position: [s * 0.124, 0.162, 0.034],
        rotation: [0, s * 0.18, s * 0.12],
        taperY: 0.1,
      }),
      muscleBaseMaterial,
    );

    // 23. transversus_abdominis (deep horizontal core corset tucked inside abs/obliques)
    addGeometryMesh(
      doc,
      buffer,
      bones.Spine,
      `transversus_abdominis_${side}`,
      sculptEllipsoid({
        scale: [0.078, 0.115, 0.064],
        position: [s * 0.076, 0.158, 0.062],
        rotation: [0, s * 0.35, 0],
        flattenZ: 0.25,
      }),
      muscleBaseMaterial,
    );

    // 24. gluteus_medius (deep upper-lateral hip abductor above gluteus maximus)
    addGeometryMesh(
      doc,
      buffer,
      bones.Hips,
      `gluteus_medius_${side}`,
      sculptEllipsoid({
        scale: [0.054, 0.074, 0.068],
        position: [s * 0.136, 0.052, -0.028],
        rotation: [0.06, -s * 0.18, -s * 0.22],
        taperY: 0.22,
      }),
      muscleBaseMaterial,
    );

    // 25. adductors (deep inner thigh group)
    addGeometryMesh(
      doc,
      buffer,
      bones[legUpKey],
      `adductors_${side}`,
      sculptEllipsoid({
        scale: [0.044, 0.155, 0.052],
        position: [-s * 0.044, -0.172, 0.002],
        rotation: [0, 0, s * 0.14],
        taperY: 0.34,
      }),
      muscleBaseMaterial,
    );
  }

  // 1. Export universal standard GLB (zero Web Worker required, works under strict CSP worker-src 'none')
  const standardOutPath = path.join(MODELS_DIR, 'human_muscles_v1.glb');
  await io.write(standardOutPath, doc);
  const standardStats = fs.statSync(standardOutPath);
  console.log(
    `Generated ${path.relative(ROOT_DIR, standardOutPath)} (${(standardStats.size / 1024).toFixed(1)} KB, standard GLB)`,
  );

  // 2. Also export Draco-compressed GLB variant to keep the Draco compression pipeline verified
  doc.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
    encodeSpeed: 5,
    decodeSpeed: 5,
  });

  const dracoOutPath = path.join(MODELS_DIR, 'human_muscles_v1.draco.glb');
  await io.write(dracoOutPath, doc);
  const dracoStats = fs.statSync(dracoOutPath);
  console.log(
    `Generated ${path.relative(ROOT_DIR, dracoOutPath)} (${(dracoStats.size / 1024).toFixed(1)} KB, Draco compressed)`,
  );
}

function repDepth(phase) {
  return 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
}

function defaultPose() {
  const pose = {};
  for (const bone of BONE_ORDER) {
    pose[bone] = {
      pos: [...BONE_BASE_POSITIONS[bone]],
      rot: [0, 0, 0],
    };
  }
  return pose;
}

// Exact Z-Anatomy lower-limb rest offsets for FK ground-contact solving
const Z_LEG_OFFSETS = {
  LeftUpLeg: new THREE.Vector3(0.106, -0.049, 0.006),
  LeftLeg: new THREE.Vector3(-0.023, -0.456, -0.027),
  LeftFoot: new THREE.Vector3(-0.005, -0.395, 0.0),
};

function solveStandingGroundY(p) {
  const mRoot = new THREE.Matrix4().compose(
    new THREE.Vector3(...p.RigRoot.pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.RigRoot.rot, 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  );
  const mHips = new THREE.Matrix4().compose(
    new THREE.Vector3(...p.Hips.pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.Hips.rot, 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  );
  const mUp = new THREE.Matrix4().compose(
    Z_LEG_OFFSETS.LeftUpLeg,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.LeftUpLeg.rot, 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  );
  const mLeg = new THREE.Matrix4().compose(
    Z_LEG_OFFSETS.LeftLeg,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.LeftLeg.rot, 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  );
  const mFoot = new THREE.Matrix4().compose(
    Z_LEG_OFFSETS.LeftFoot,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.LeftFoot.rot, 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  );
  const worldFoot = mRoot.multiply(mHips).multiply(mUp).multiply(mLeg).multiply(mFoot);
  const heel = new THREE.Vector3(0, -0.06, -0.03).applyMatrix4(worldFoot);
  const ball = new THREE.Vector3(0, -0.06, 0.11).applyMatrix4(worldFoot);
  const lowestY = Math.min(heel.y, ball.y);
  p.Hips.pos[1] -= lowestY;
}

const EXERCISE_POSE_EVALUATORS = {
  barbell_back_squat(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // True hip flexion with braced neutral spine (minimal lumbar flexion)
    p.Hips.pos = [0, 0.96, -t * 0.14];
    p.Hips.rot = [t * 0.38, 0, 0];
    p.Spine.rot = [t * 0.06, 0, 0];
    p.Neck.rot = [-t * 0.30, 0, 0];

    p.LeftUpLeg.rot = [-t * 1.48, 0, 0.10];
    p.RightUpLeg.rot = [-t * 1.48, 0, -0.10];
    p.LeftLeg.rot = [t * 1.38, 0, 0];
    p.RightLeg.rot = [t * 1.38, 0, 0];
    p.LeftFoot.rot = [-t * 0.28, 0, 0];
    p.RightFoot.rot = [-t * 0.28, 0, 0];

    // Proper back-squat rack grip: shoulder abducted + externally rotated, elbow flexed on X axis (NOT Z!)
    p.LeftArm.rot = [0.22, -0.45, 0.92];
    p.RightArm.rot = [0.22, 0.45, -0.92];
    p.LeftForeArm.rot = [-1.72, 0, 0];
    p.RightForeArm.rot = [-1.72, 0, 0];

    solveStandingGroundY(p);
    return p;
  },

  barbell_bench_press(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    p.RigRoot.rot = [-Math.PI / 2, 0, 0];
    p.RigRoot.pos = [0, 0.52, 0.18];
    p.Hips.pos = [0, 0, 0];

    // Athletic feet-planted knee bend (75 deg, avoids posterior knee collapse)
    p.LeftUpLeg.rot = [-0.28, 0, 0.10];
    p.RightUpLeg.rot = [-0.28, 0, -0.10];
    p.LeftLeg.rot = [1.28, 0, 0];
    p.RightLeg.rot = [1.28, 0, 0];

    // Horizontal push with 45-55 deg tucked elbows (avoids 90 deg posterior-delt shear)
    p.LeftArm.rot = [-1.42 + t * 0.62, 0, 0.24 + t * 0.66];
    p.RightArm.rot = [-1.42 + t * 0.62, 0, -(0.24 + t * 0.66)];
    p.LeftForeArm.rot = [-0.14 - t * 1.28, 0, 0];
    p.RightForeArm.rot = [-0.14 - t * 1.28, 0, 0];
    return p;
  },

  conventional_deadlift(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    const hinge = 1 - t;
    // True hip hinge at Hips with braced neutral Spine (prevents lumbar rounding & core crushing)
    p.Hips.pos = [0, 0.96, -hinge * 0.16];
    p.Hips.rot = [hinge * 0.88, 0, 0];
    p.Spine.rot = [hinge * 0.06, 0, 0];
    p.Neck.rot = [-hinge * 0.36, 0, 0];

    p.LeftUpLeg.rot = [-hinge * 1.48, 0, 0.07];
    p.RightUpLeg.rot = [-hinge * 1.48, 0, -0.07];
    p.LeftLeg.rot = [hinge * 0.86, 0, 0];
    p.RightLeg.rot = [hinge * 0.86, 0, 0];
    p.LeftFoot.rot = [-hinge * 0.26, 0, 0];
    p.RightFoot.rot = [-hinge * 0.26, 0, 0];

    // Arms hang straight vertically toward floor
    p.LeftArm.rot = [-hinge * 0.94, 0, 0.05];
    p.RightArm.rot = [-hinge * 0.94, 0, -0.05];

    solveStandingGroundY(p);
    return p;
  },

  lat_pulldown(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // Slight thoracic extension chest-up; scapular-plane wide V-grip capped at physiological ~126 deg GH elevation
    p.Spine.rot = [-0.10 - t * 0.08, 0, 0];
    p.LeftArm.rot = [-0.42 + t * 0.32, 0, 2.20 - t * 1.52];
    p.RightArm.rot = [-0.42 + t * 0.32, 0, -(2.20 - t * 1.52)];
    p.LeftForeArm.rot = [-0.14 - t * 1.44, 0, 0];
    p.RightForeArm.rot = [-0.14 - t * 1.44, 0, 0];
    return p;
  },

  bent_over_row(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // True hip hinge at Hips with rigid neutral Spine
    p.Hips.pos = [0, 0.96, -0.10];
    p.Hips.rot = [0.82, 0, 0];
    p.Spine.rot = [0.05, 0, 0];
    p.Neck.rot = [-0.36, 0, 0];

    p.LeftUpLeg.rot = [-1.08, 0, 0.07];
    p.RightUpLeg.rot = [-1.08, 0, -0.07];
    p.LeftLeg.rot = [0.42, 0, 0];
    p.RightLeg.rot = [0.42, 0, 0];
    p.LeftFoot.rot = [-0.16, 0, 0];
    p.RightFoot.rot = [-0.16, 0, 0];

    p.LeftArm.rot = [-0.84 + t * 1.08, 0, 0.12 + t * 0.08];
    p.RightArm.rot = [-0.84 + t * 1.08, 0, -(0.12 + t * 0.08)];
    p.LeftForeArm.rot = [-0.10 - t * 1.42, 0, 0];
    p.RightForeArm.rot = [-0.10 - t * 1.42, 0, 0];

    solveStandingGroundY(p);
    return p;
  },

  overhead_press(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // Scapular-plane press from rack (~62 deg) to physiological overhead lockout (~130 deg)
    p.Spine.rot = [-0.04, 0, 0];
    p.LeftArm.rot = [-0.36 - t * 0.12, 0, 1.08 + t * 1.18];
    p.RightArm.rot = [-0.36 - t * 0.12, 0, -(1.08 + t * 1.18)];
    p.LeftForeArm.rot = [-1.58 * (1 - t) - 0.08, 0, 0];
    p.RightForeArm.rot = [-1.58 * (1 - t) - 0.08, 0, 0];
    return p;
  },

  dumbbell_bicep_curl(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    p.LeftArm.rot = [0.04, 0, 0.14];
    p.RightArm.rot = [0.04, 0, -0.14];
    p.LeftForeArm.rot = [-0.14 - t * 1.88, 0, 0];
    p.RightForeArm.rot = [-0.14 - t * 1.88, 0, 0];
    return p;
  },

  forearm_plank(phase) {
    const p = defaultPose();
    const breathe = Math.sin(phase * Math.PI * 2) * 0.008;
    // Prone straight line grounded cleanly on forearms and toes (Y_min ≈ 0.00m)
    p.RigRoot.rot = [Math.PI / 2 - 0.15, 0, 0];
    p.RigRoot.pos = [0, 0.256 + breathe, -0.05];
    p.Hips.pos = [0, 0, 0];
    p.Spine.rot = [0.02, 0, 0];

    p.LeftArm.rot = [-1.42, 0, 0.12];
    p.RightArm.rot = [-1.42, 0, -0.12];
    p.LeftForeArm.rot = [-1.45, 0, 0];
    p.RightForeArm.rot = [-1.45, 0, 0];
    p.LeftFoot.rot = [1.05, 0, 0];
    p.RightFoot.rot = [1.05, 0, 0];
    return p;
  },

  romanian_deadlift(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // True hip hinge at Hips (60 deg) with neutral braced Spine (prevents core crushing)
    p.Hips.pos = [0, 0.96, -t * 0.20];
    p.Hips.rot = [t * 1.04, 0, 0];
    p.Spine.rot = [t * 0.05, 0, 0];
    p.Neck.rot = [-t * 0.38, 0, 0];

    p.LeftUpLeg.rot = [-t * 1.24, 0, 0.06];
    p.RightUpLeg.rot = [-t * 1.24, 0, -0.06];
    p.LeftLeg.rot = [t * 0.26, 0, 0];
    p.RightLeg.rot = [t * 0.26, 0, 0];
    p.LeftFoot.rot = [-t * 0.06, 0, 0];
    p.RightFoot.rot = [-t * 0.06, 0, 0];

    // Arms hang straight vertical in world space
    p.LeftArm.rot = [-t * 1.08, 0, 0.05];
    p.RightArm.rot = [-t * 1.08, 0, -0.05];

    solveStandingGroundY(p);
    return p;
  },

  parallel_bar_dip(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    // Elevated suspended torso with slight chest-forward lean and physiological <= 47 deg shoulder extension
    p.Hips.pos = [0, 1.22 - t * 0.22, 0];
    p.Hips.rot = [0.22 + t * 0.10, 0, 0];
    p.Spine.rot = [0.04, 0, 0];
    p.Neck.rot = [-0.14, 0, 0];

    p.LeftUpLeg.rot = [-0.24, 0, 0.06];
    p.RightUpLeg.rot = [-0.24, 0, -0.06];
    p.LeftLeg.rot = [1.22, 0, 0];
    p.RightLeg.rot = [1.22, 0, 0];

    p.LeftArm.rot = [0.14 + t * 0.66, 0, 0.16 + t * 0.22];
    p.RightArm.rot = [0.14 + t * 0.66, 0, -(0.16 + t * 0.22)];
    p.LeftForeArm.rot = [-0.16 - t * 1.38, 0, 0];
    p.RightForeArm.rot = [-0.16 - t * 1.38, 0, 0];
    return p;
  },

  hammer_curl(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    p.LeftArm.rot = [0.04, 0, 0.15];
    p.RightArm.rot = [0.04, 0, -0.15];
    // Neutral grip orientation with pure physiological elbow flexion
    p.LeftForeArm.rot = [-0.12 - t * 1.88, -0.26, 0];
    p.RightForeArm.rot = [-0.12 - t * 1.88, 0.26, 0];
    return p;
  },

  standing_calf_raise(phase) {
    const p = defaultPose();
    const t = repDepth(phase);
    p.Spine.rot = [-t * 0.02, 0, 0];
    p.LeftFoot.rot = [t * 0.48, 0, 0];
    p.RightFoot.rot = [t * 0.48, 0, 0];
    p.LeftArm.rot = [0, 0, 0.12];
    p.RightArm.rot = [0, 0, -0.12];
    solveStandingGroundY(p);
    return p;
  },
};

async function buildAnimationClip(io, exerciseId, evaluator) {
  const doc = new Document();
  const buffer = doc.createBuffer(`${exerciseId}_anim_buf`);
  const scene = doc.createScene(`${exerciseId}_scene`);
  const nodes = createSkeletonNodes(doc, scene);
  const animation = doc.createAnimation(exerciseId);

  const STEPS = 32;
  const times = new Float32Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) {
    times[i] = i / STEPS;
  }

  const timeAccessor = doc
    .createAccessor(`${exerciseId}_times`)
    .setType('SCALAR')
    .setArray(times)
    .setBuffer(buffer);

  const sampledPoses = [];
  for (let i = 0; i <= STEPS; i++) {
    sampledPoses.push(evaluator(times[i]));
  }

  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const prevQuat = new THREE.Quaternion();

  for (const boneName of BONE_ORDER) {
    const rotValues = new Float32Array((STEPS + 1) * 4);
    const includeTranslation = boneName === 'RigRoot' || boneName === 'Hips';
    const posValues = includeTranslation ? new Float32Array((STEPS + 1) * 3) : null;

    for (let i = 0; i <= STEPS; i++) {
      const sample = sampledPoses[i][boneName];
      if (posValues) {
        posValues[i * 3] = sample.pos[0];
        posValues[i * 3 + 1] = sample.pos[1];
        posValues[i * 3 + 2] = sample.pos[2];
      }

      euler.set(sample.rot[0], sample.rot[1], sample.rot[2], 'XYZ');
      quat.setFromEuler(euler);
      if (i > 0 && quat.dot(prevQuat) < 0) {
        quat.set(-quat.x, -quat.y, -quat.z, -quat.w);
      }
      prevQuat.copy(quat);

      rotValues[i * 4] = quat.x;
      rotValues[i * 4 + 1] = quat.y;
      rotValues[i * 4 + 2] = quat.z;
      rotValues[i * 4 + 3] = quat.w;
    }

    if (posValues) {
      const posAccessor = doc
        .createAccessor(`${boneName}_pos_vals`)
        .setType('VEC3')
        .setArray(posValues)
        .setBuffer(buffer);

      const posSampler = doc
        .createAnimationSampler(`${boneName}_pos_sampler`)
        .setInput(timeAccessor)
        .setOutput(posAccessor)
        .setInterpolation('LINEAR');

      const posChannel = doc
        .createAnimationChannel(`${boneName}_pos_channel`)
        .setTargetNode(nodes[boneName])
        .setTargetPath('translation')
        .setSampler(posSampler);

      animation.addSampler(posSampler).addChannel(posChannel);
    }

    const rotAccessor = doc
      .createAccessor(`${boneName}_rot_vals`)
      .setType('VEC4')
      .setArray(rotValues)
      .setBuffer(buffer);

    const rotSampler = doc
      .createAnimationSampler(`${boneName}_rot_sampler`)
      .setInput(timeAccessor)
      .setOutput(rotAccessor)
      .setInterpolation('LINEAR');

    const rotChannel = doc
      .createAnimationChannel(`${boneName}_rot_channel`)
      .setTargetNode(nodes[boneName])
      .setTargetPath('rotation')
      .setSampler(rotSampler);

    animation.addSampler(rotSampler).addChannel(rotChannel);
  }

  const outPath = path.join(ANIMATIONS_DIR, `${exerciseId}.glb`);
  await io.write(outPath, doc);
  const stats = fs.statSync(outPath);
  console.log(`Generated ${path.relative(ROOT_DIR, outPath)} (${(stats.size / 1024).toFixed(1)} KB)`);
}

function copyDracoDecoders() {
  fs.mkdirSync(DRACO_OUT_DIR, { recursive: true });
  const files = ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js'];
  for (const file of files) {
    fs.copyFileSync(path.join(DRACO_SRC_DIR, file), path.join(DRACO_OUT_DIR, file));
  }
  console.log(`Copied Draco decoders to ${path.relative(ROOT_DIR, DRACO_OUT_DIR)}/`);
}

async function main() {
  const animationsOnly = process.argv.includes('--animations-only');
  fs.mkdirSync(ANIMATIONS_DIR, { recursive: true });
  copyDracoDecoders();

  const io = new NodeIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });

  if (!animationsOnly) {
    await buildMainModel(io);
  } else {
    console.log('Skipping placeholder main model (--animations-only).');
  }

  for (const [exerciseId, evaluator] of Object.entries(EXERCISE_POSE_EVALUATORS)) {
    await buildAnimationClip(io, exerciseId, evaluator);
  }

  console.log(
    animationsOnly
      ? 'All 12 animation GLB tracks regenerated successfully.'
      : 'All placeholder GLB assets generated successfully.',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
