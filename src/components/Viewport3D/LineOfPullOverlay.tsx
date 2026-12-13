import { useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getExerciseById } from '../../data/catalog';
import type { SkeletonBoneMap } from '../../engine/ikController';
import { resolveMuscleLineOfPull } from '../../engine/muscleDeformer';
import { useAppStore } from '../../store/useAppStore';

interface LineOfPullOverlayProps {
  bonesRef: MutableRefObject<SkeletonBoneMap>;
}

const MAX_SLOTS = 8; // Two bilateral paths with up to two segments each.
const UP_VEC = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _conePos = new THREE.Vector3();

interface SlotRefs {
  group: THREE.Group | null;
  originNode: THREE.Mesh | null;
  insertionNode: THREE.Mesh | null;
  shaft: THREE.Mesh | null;
  pullConeA: THREE.Mesh | null;
  pullConeB: THREE.Mesh | null;
}

/**
 * 3D Biomechanical Line of Pull Overlay:
 * Renders taut origin (fixed gold anchor) -> insertion (moving cyan-rose anchor) pull vectors
 * with animated directional cones sliding FROM insertion TOWARD origin so the user visually
 * sees how muscle shortening pulls the distal bone toward the proximal anchor!
 */
export function LineOfPullOverlay({ bonesRef }: LineOfPullOverlayProps) {
  const showLineOfPull = useAppStore((s) => s.showLineOfPull);

  const slotsRef = useRef<SlotRefs[]>(
    Array.from({ length: MAX_SLOTS }, () => ({
      group: null,
      originNode: null,
      insertionNode: null,
      shaft: null,
      pullConeA: null,
      pullConeB: null,
    })),
  );
  const clockRef = useRef(0);

  useFrame((_, delta) => {
    const state = useAppStore.getState();
    const bones = bonesRef.current;
    clockRef.current = (clockRef.current + Math.min(delta, 0.05) * 1.15) % 1;

    // Hide all slots first when disabled or skeleton not yet loaded
    if (!state.showLineOfPull || !bones.RigRoot) {
      for (const slot of slotsRef.current) {
        if (slot.group) slot.group.visible = false;
      }
      return;
    }

    // Decide which 1-2 muscles to visualize Lines of Pull for:
    // Priority 1: Focused (selected or hovered) muscle
    // Priority 2: Top primary agonist(s) of current live activation or preset exercise
    const targetMuscles: string[] = [];
    const focused = state.selectedMuscleId ?? state.hoveredMuscleId;
    if (focused) {
      targetMuscles.push(focused);
    } else if (
      state.appMode === 'free_pose' || state.weightDisplayMode === 'dynamic'
    ) {
      for (const act of state.liveActivations) {
        if (act.role === 'primary' && targetMuscles.length < 2) {
          targetMuscles.push(act.muscleId);
        }
      }
      if (targetMuscles.length === 0 && state.liveActivations[0]) {
        targetMuscles.push(state.liveActivations[0].muscleId);
      }
    } else {
      const exercise = getExerciseById(state.currentExerciseId);
      for (const act of exercise.muscles) {
        if (act.role === 'primary' && targetMuscles.length < 2) {
          targetMuscles.push(act.muscleId);
        }
      }
      if (targetMuscles.length === 0 && exercise.muscles[0]) {
        targetMuscles.push(exercise.muscles[0].muscleId);
      }
    }

    // Respect unilateral load point in Free Pose mode
    let sides: Array<'l' | 'r'> = ['l', 'r'];
    if (state.appMode === 'free_pose' && !focused) {
      if (state.freePose.loadPoint === 'left_hand') sides = ['l'];
      else if (state.freePose.loadPoint === 'right_hand') sides = ['r'];
    }

    const segments = targetMuscles.flatMap(mid => resolveMuscleLineOfPull(bones, mid, sides))
      .flatMap(({points}) => points.slice(1).map((insertionWorld,i) => ({
        isOrigin:i===0, isInsertion:i===points.length-2, originWorld:points[i]!, insertionWorld, length:points[i]!.distanceTo(insertionWorld),
      })));

    const flowA = clockRef.current; // 0 -> 1 sliding from insertion toward origin
    const flowB = (clockRef.current + 0.5) % 1;

    for (let i = 0; i < MAX_SLOTS; i++) {
      const slot = slotsRef.current[i]!;
      const seg = segments[i];
      if (!slot.group) continue;

      if (!seg) {
        slot.group.visible = false;
        continue;
      }

      slot.group.visible = true;

      // Direction from Insertion -> Origin (direction of contractile pull!)
      _dir.subVectors(seg.originWorld, seg.insertionWorld).normalize();
      _mid.addVectors(seg.originWorld, seg.insertionWorld).multiplyScalar(0.5);
      _quat.setFromUnitVectors(UP_VEC, _dir);

      if (slot.originNode) {
        slot.originNode.visible = seg.isOrigin;
        slot.originNode.position.copy(seg.originWorld);
      }
      if (slot.insertionNode) {
        slot.insertionNode.visible = seg.isInsertion;
        slot.insertionNode.position.copy(seg.insertionWorld);
      }
      if (slot.shaft) {
        slot.shaft.position.copy(_mid);
        slot.shaft.quaternion.copy(_quat);
        slot.shaft.scale.set(1, seg.length, 1);
      }

      // Two sleek directional pull cones sliding from Insertion -> Origin along the tension vector
      const tA = 0.16 + flowA * 0.68;
      const tB = 0.16 + flowB * 0.68;
      if (slot.pullConeA) {
        _conePos.lerpVectors(seg.insertionWorld, seg.originWorld, tA);
        slot.pullConeA.position.copy(_conePos);
        slot.pullConeA.quaternion.copy(_quat);
      }
      if (slot.pullConeB) {
        _conePos.lerpVectors(seg.insertionWorld, seg.originWorld, tB);
        slot.pullConeB.position.copy(_conePos);
        slot.pullConeB.quaternion.copy(_quat);
      }
    }
  });

  if (!showLineOfPull) return null;

  return (
    <group name="LineOfPullOverlay">
      {Array.from({ length: MAX_SLOTS }, (_, idx) => (
        <group
          key={`lop-slot-${idx}`}
          ref={(el) => {
            slotsRef.current[idx]!.group = el;
          }}
          visible={false}
        >
          {/* Proximal Origin Anchor (Fixed End — Amber Gold) */}
          <mesh
            ref={(el) => {
              slotsRef.current[idx]!.originNode = el;
            }}
            renderOrder={17}
          >
            <sphereGeometry args={[0.017, 14, 14]} />
            <meshBasicMaterial color="#fbbf24" depthTest={false} transparent opacity={0.95} />
          </mesh>

          {/* Distal Insertion Anchor (Pulled Moving End — Electric Rose-White) */}
          <mesh
            ref={(el) => {
              slotsRef.current[idx]!.insertionNode = el;
            }}
            renderOrder={17}
          >
            <sphereGeometry args={[0.015, 14, 14]} />
            <meshBasicMaterial color="#38bdf8" depthTest={false} transparent opacity={0.95} />
          </mesh>

          {/* Taut Tension Vector Shaft */}
          <mesh
            ref={(el) => {
              slotsRef.current[idx]!.shaft = el;
            }}
            renderOrder={16}
          >
            <cylinderGeometry args={[0.0042, 0.0042, 1, 10]} />
            <meshBasicMaterial color="#fef08a" depthTest={false} transparent opacity={0.82} />
          </mesh>

          {/* Animated Directional Pull Cones (Insertion -> Origin) */}
          <mesh
            ref={(el) => {
              slotsRef.current[idx]!.pullConeA = el;
            }}
            renderOrder={18}
          >
            <coneGeometry args={[0.014, 0.036, 12]} />
            <meshBasicMaterial color="#fde047" depthTest={false} transparent opacity={0.95} />
          </mesh>
          <mesh
            ref={(el) => {
              slotsRef.current[idx]!.pullConeB = el;
            }}
            renderOrder={18}
          >
            <coneGeometry args={[0.014, 0.036, 12]} />
            <meshBasicMaterial color="#fde047" depthTest={false} transparent opacity={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
