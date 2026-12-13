import * as THREE from 'three';
import type { SkeletonBoneMap } from './ikController';

// Secondary joints preserve the imported track space. The arm remains the IK
// control, so derived scapular rotation is never applied twice to the hand.
export function driveSecondaryJoints(bones: SkeletonBoneMap) {
  if (bones.Lumbar && bones.Spine) {
    bones.Lumbar.quaternion.identity().slerp(bones.Spine.quaternion, 0.5);
  }
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const arm = bones[`${side}Arm`];
    const clavicle = bones[`${side}Clavicle`];
    const scapula = bones[`${side}Scapula`];
    if (!arm || !clavicle || !scapula) continue;
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(arm.quaternion);
    const elevation = Math.acos(THREE.MathUtils.clamp(-down.y, -1, 1));
    // Approximate shoulder rhythm with a smooth onset. Angles are rig controls,
    // independent of total body orientation and playback speed.
    const lift = THREE.MathUtils.smoothstep(elevation, 0.25, 2.9);
    const reach = down.z * 0.12;
    clavicle.rotation.set(0, -sign * reach, sign * lift * 0.14);
    scapula.rotation.set(-0.13 * lift, -sign * reach, sign * lift * 0.52);
  }
}

// Find complete, disconnected bones; never split a triangle by coordinate.
function components(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position');
  const parent = Array.from({ length: pos.count }, (_, i) => i);
  function find(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  }
  const ix = g.getIndex()!;
  for (let i = 0; i < ix.count; i += 3) {
    const root = find(ix.getX(i));
    parent[find(ix.getX(i + 1))] = root;
    parent[find(ix.getX(i + 2))] = root;
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(i);
  }
  return groups.values();
}

function rebind(mesh: THREE.SkinnedMesh) {
  const g = mesh.geometry;
  const p = g.getAttribute('position');
  const ix = g.getAttribute('skinIndex');
  const w = g.getAttribute('skinWeight');
  const ids = new Map(mesh.skeleton.bones.map((b, i) => [b.name, i]));
  const id = (name: string) => ids.get(name)!;
  if (mesh.name === 'bone_spine_ribcage' && g.index) {
    for (const vertices of components(g)) {
      const box = new THREE.Box3();
      for (const i of vertices) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
      const { min, max } = box;
      const side = min.x + max.x > 0 ? 'Left' : 'Right';
      const outer = Math.max(Math.abs(min.x), Math.abs(max.x));
      let bone: string | undefined;
      // Bounds from the Y-up 1.82 m Z-Anatomy asset, metres.
      if (outer > 0.17 && max.y > 1.49 && min.z < -0.08) bone = `${side}Scapula`;
      else if (outer > 0.15 && min.y > 1.46 && max.y < 1.54) bone = `${side}Clavicle`;
      else if (max.y < 1.24 && outer < 0.06) bone = 'Lumbar';
      if (bone)
        for (const i of vertices) {
          ix.setXYZW(i, id(bone), 0, 0, 0);
          w.setXYZW(i, 1, 0, 0, 0);
        }
    }
  }
  const mid = mesh.userData.muscleId as string | undefined;
  const side = mesh.userData.muscleSide === 'r' ? 'Right' : 'Left';
  const scapula = id(`${side}Scapula`),
    clavicle = id(`${side}Clavicle`);
  const arm = id(`${side}Arm`),
    spine = id('Spine');
  const support = mid === 'deltoid_anterior' ? clavicle : scapula;
  const anchors = [
    'deltoid_anterior',
    'deltoid_lateral',
    'deltoid_posterior',
    'rotator_cuff',
    'teres_major',
    'biceps_brachii',
    'triceps_brachii',
  ];
  if (!mid) return;
  const distal = ['pectoralis_major', 'latissimus_dorsi', 'teres_major', 'rotator_cuff'].includes(
    mid,
  );
  const humeral = (i: number) => {
    for (let k = 0; k < 4; k++) if (ix.getComponent(i, k) === arm) return w.getComponent(i, k);
    return 0;
  };
  let max = 0;
  if (distal) for (let i = 0; i < p.count; i++) max = Math.max(max, humeral(i));
  for (let i = 0; i < p.count; i++) {
    if (mid === 'serratus_anterior' || mid === 'trapezius_mid_lower') {
      const blend =
        mid === 'serratus_anterior'
          ? THREE.MathUtils.smoothstep(-p.getZ(i), 0.015, 0.09)
          : THREE.MathUtils.smoothstep(Math.abs(p.getX(i)), 0.035, 0.135);
      ix.setXYZW(i, spine, scapula, 0, 0);
      w.setXYZW(i, 1 - blend, blend, 0, 0);
    } else if (anchors.includes(mid) || mid === 'trapezius_upper') {
      for (let k = 0; k < 4; k++)
        if (ix.getComponent(i, k) === spine) {
          ix.setComponent(i, k, mid === 'trapezius_upper' ? clavicle : support);
        }
    }
    if (max > 0) {
      // Retain the artist's taper except at the humeral end. Rescale all
      // remaining influences proportionally to preserve the partition of unity.
      const old = humeral(i);
      if (old <= 0 || old >= 1) continue;
      const next = THREE.MathUtils.lerp(old, 1, THREE.MathUtils.smoothstep(old / max, 0.55, 1));
      for (let k = 0; k < 4; k++) {
        const f = w.getComponent(i, k);
        w.setComponent(i, k, ix.getComponent(i, k) === arm ? next : (f * (1 - next)) / (1 - old));
      }
    }
  }
}

export function extendSkin(root: THREE.Object3D, joints: THREE.Bone[]) {
  root.updateMatrixWorld(true);
  const upgraded = new Map<THREE.Skeleton, THREE.Skeleton>();
  root.traverse((mesh) => {
    if (
      !(mesh instanceof THREE.SkinnedMesh) ||
      !mesh.geometry.hasAttribute('skinWeight') ||
      !mesh.geometry.hasAttribute('skinIndex')
    )
      return;
    if (
      !['Spine', 'LeftArm', 'RightArm'].every((name) =>
        mesh.skeleton.bones.some((b) => b.name === name),
      )
    )
      return;
    const original = mesh.skeleton;
    let skin = upgraded.get(original);
    if (!skin) {
      skin = new THREE.Skeleton(
        [...original.bones, ...joints],
        [...original.boneInverses, ...joints.map((b) => b.matrixWorld.clone().invert())],
      );
      upgraded.set(original, skin);
    }
    mesh.bind(skin, mesh.bindMatrix);
    rebind(mesh);
  });
}
