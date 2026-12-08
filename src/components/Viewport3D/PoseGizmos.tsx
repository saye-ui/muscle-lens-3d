import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  solveHandleDragIntoJointPose,
  type SkeletonBoneMap,
} from '../../engine/ikController';
import { useAppStore, type DragTargetId } from '../../store/useAppStore';
import type { IkHandleId, Vec3Tuple } from '../../types/anatomy';

interface PoseGizmosProps {
  bonesRef: MutableRefObject<SkeletonBoneMap>;
  achievedHandlesRef: MutableRefObject<Record<IkHandleId, Vec3Tuple>>;
  loadAnchorsRef: MutableRefObject<THREE.Vector3[]>;
}

const CORE_HANDLE_SPECS: Array<{
  id: IkHandleId;
  color: string;
  emissive: string;
  radius: number;
  midLimb?: boolean;
}> = [
  { id: 'leftHand', color: '#38bdf8', emissive: '#0284c7', radius: 0.04 },
  { id: 'rightHand', color: '#38bdf8', emissive: '#0284c7', radius: 0.04 },
  { id: 'leftFoot', color: '#a78bfa', emissive: '#6d28d9', radius: 0.042 },
  { id: 'rightFoot', color: '#a78bfa', emissive: '#6d28d9', radius: 0.042 },
  { id: 'hips', color: '#f59e0b', emissive: '#b45309', radius: 0.05 },
  { id: 'chest', color: '#34d399', emissive: '#059669', radius: 0.044 },
  { id: 'leftElbow', color: '#2dd4bf', emissive: '#0f766e', radius: 0.03, midLimb: true },
  { id: 'rightElbow', color: '#2dd4bf', emissive: '#0f766e', radius: 0.03, midLimb: true },
  { id: 'leftKnee', color: '#818cf8', emissive: '#4338ca', radius: 0.032, midLimb: true },
  { id: 'rightKnee', color: '#818cf8', emissive: '#4338ca', radius: 0.032, midLimb: true },
];

const ARROW_SHAFT_LEN = 0.34;
const ARROW_HEAD_LEN = 0.11;
const ARROW_TOTAL_LEN = ARROW_SHAFT_LEN + ARROW_HEAD_LEN;
const UP_VEC = new THREE.Vector3(0, 1, 0);

export function PoseGizmos({
  bonesRef,
  achievedHandlesRef,
  loadAnchorsRef,
}: PoseGizmosProps) {
  const { camera, gl } = useThree();
  const appMode = useAppStore((s) => s.appMode);
  const analysisViewMode = useAppStore((s) => s.analysisViewMode);
  const showMidLimbHandles = useAppStore((s) => s.freePose.showMidLimbHandles);
  const activeDragHandle = useAppStore((s) => s.activeDragHandle);
  const setActiveDragHandle = useAppStore((s) => s.setActiveDragHandle);
  const commitSolvedPose = useAppStore((s) => s.commitSolvedPose);
  const setForceDirection = useAppStore((s) => s.setForceDirection);

  const [hoveredId, setHoveredId] = useState<DragTargetId>(null);

  const handleGroupRefs = useRef<Partial<Record<IkHandleId, THREE.Group | null>>>({});
  const arrowGroupRefs = useRef<Array<THREE.Group | null>>([null, null]);

  const dragInfoRef = useRef<{
    targetId: Exclude<DragTargetId, null>;
    plane: THREE.Plane;
    offset: THREE.Vector3;
    arrowOrigin: THREE.Vector3;
  } | null>(null);

  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const hitPointRef = useRef(new THREE.Vector3());
  const camDirRef = useRef(new THREE.Vector3());

  useEffect(() => {
    const dom = gl.domElement;

    const handleWindowPointerMove = (ev: PointerEvent) => {
      const drag = dragInfoRef.current;
      if (!drag) return;

      const rect = dom.getBoundingClientRect();
      ndcRef.current.set(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      );

      raycasterRef.current.setFromCamera(ndcRef.current, camera);
      const hit = raycasterRef.current.ray.intersectPlane(drag.plane, hitPointRef.current);
      if (!hit) return;

      if (drag.targetId === 'force_arrow') {
        const vec = hit.clone().sub(drag.arrowOrigin);
        if (vec.lengthSq() > 0.0025) {
          vec.normalize();
          setForceDirection([vec.x, vec.y, vec.z]);
        }
      } else {
        const targetPos = hit.clone().add(drag.offset);
        const state = useAppStore.getState();
        const solved = solveHandleDragIntoJointPose(
          bonesRef.current,
          state.freePose.jointPose,
          drag.targetId,
          [targetPos.x, targetPos.y, targetPos.z],
          state.freePose.mirrorMode,
          state.freePose.pinFeet,
        );
        commitSolvedPose(solved.jointPose, solved.pinFeet);
      }
    };

    const handleWindowPointerUp = () => {
      if (!dragInfoRef.current) return;
      dragInfoRef.current = null;
      setActiveDragHandle(null);
      document.body.style.cursor = 'auto';
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [bonesRef, camera, commitSolvedPose, gl.domElement, setActiveDragHandle, setForceDirection]);

  useFrame(() => {
    if (appMode !== 'free_pose') return;
    const achieved = achievedHandlesRef.current;

    for (const spec of CORE_HANDLE_SPECS) {
      const grp = handleGroupRefs.current[spec.id];
      const pos = achieved[spec.id];
      if (grp && pos) {
        grp.position.set(pos[0], pos[1], pos[2]);
      }
    }

    const anchors = loadAnchorsRef.current;
    const fDirArr = useAppStore.getState().freePose.forceDirection;
    const fDir = new THREE.Vector3(fDirArr[0], fDirArr[1], fDirArr[2]);
    if (fDir.lengthSq() < 1e-5) fDir.set(0, -1, 0);
    else fDir.normalize();

    const arrowQuat = new THREE.Quaternion().setFromUnitVectors(UP_VEC, fDir);

    for (let i = 0; i < 2; i++) {
      const arrowGrp = arrowGroupRefs.current[i];
      if (!arrowGrp) continue;
      const anchor = anchors[i];
      if (anchor && analysisViewMode === 'activation') {
        arrowGrp.visible = true;
        arrowGrp.position.copy(anchor);
        arrowGrp.quaternion.copy(arrowQuat);
      } else {
        arrowGrp.visible = false;
      }
    }
  });

  if (appMode !== 'free_pose') return null;

  const visibleSpecs = CORE_HANDLE_SPECS.filter((s) => !s.midLimb || showMidLimbHandles);

  const beginHandleDrag = (e: ThreeEvent<PointerEvent>, handleId: IkHandleId) => {
    e.stopPropagation();
    const achievedPos = achievedHandlesRef.current[handleId];
    const worldPos = new THREE.Vector3(...achievedPos);
    camera.getWorldDirection(camDirRef.current);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      camDirRef.current.clone().negate(),
      worldPos,
    );
    const offset = worldPos.clone().sub(e.point);
    dragInfoRef.current = {
      targetId: handleId,
      plane,
      offset,
      arrowOrigin: worldPos,
    };
    setActiveDragHandle(handleId);
    document.body.style.cursor = 'grabbing';
  };

  const beginArrowDrag = (e: ThreeEvent<PointerEvent>, anchorIndex: number) => {
    e.stopPropagation();
    const anchor = loadAnchorsRef.current[anchorIndex] ?? new THREE.Vector3(0, 1, 0);
    const fDirArr = useAppStore.getState().freePose.forceDirection;
    const tipWorld = anchor
      .clone()
      .addScaledVector(new THREE.Vector3(...fDirArr).normalize(), ARROW_TOTAL_LEN);
    camera.getWorldDirection(camDirRef.current);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      camDirRef.current.clone().negate(),
      tipWorld,
    );
    dragInfoRef.current = {
      targetId: 'force_arrow',
      plane,
      offset: new THREE.Vector3(),
      arrowOrigin: anchor.clone(),
    };
    setActiveDragHandle('force_arrow');
    document.body.style.cursor = 'grabbing';
  };

  return (
    <group name="PoseGizmos">
      {visibleSpecs.map((spec) => {
        const isActive = activeDragHandle === spec.id;
        const isHovered = hoveredId === spec.id;
        const color = isActive ? '#facc15' : isHovered ? '#e0f2fe' : spec.color;
        const scale = isActive ? 1.24 : isHovered ? 1.14 : 1.0;

        return (
          <group
            key={spec.id}
            ref={(el) => {
              handleGroupRefs.current[spec.id] = el;
            }}
            scale={scale}
          >
            <mesh renderOrder={20}>
              <sphereGeometry args={[spec.radius * 1.48, 20, 20]} />
              <meshBasicMaterial
                color={color}
                transparent
                opacity={isActive ? 0.34 : isHovered ? 0.24 : 0.14}
                depthTest={false}
                depthWrite={false}
              />
            </mesh>

            <mesh
              renderOrder={21}
              onPointerDown={(e) => beginHandleDrag(e, spec.id)}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredId(spec.id);
                if (!dragInfoRef.current) document.body.style.cursor = 'grab';
              }}
              onPointerOut={() => {
                setHoveredId((prev) => (prev === spec.id ? null : prev));
                if (!dragInfoRef.current) document.body.style.cursor = 'auto';
              }}
            >
              <sphereGeometry args={[spec.radius, 24, 24]} />
              <meshStandardMaterial
                color={color}
                emissive={isActive ? '#ca8a04' : spec.emissive}
                emissiveIntensity={isActive ? 1.2 : isHovered ? 0.95 : 0.65}
                roughness={0.25}
                metalness={0.2}
                depthTest={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Draggable 3D External Resistance Vector Arrows */}
      {[0, 1].map((idx) => {
        const isArrowActive = activeDragHandle === 'force_arrow';
        const isArrowHovered = hoveredId === 'force_arrow';
        const arrowColor = isArrowActive ? '#fde047' : isArrowHovered ? '#fda4af' : '#f43f5e';
        const arrowEmissive = isArrowActive ? '#ca8a04' : '#be123c';

        return (
          <group
            key={`force-arrow-${idx}`}
            ref={(el) => {
              arrowGroupRefs.current[idx] = el;
            }}
            visible={false}
          >
            <mesh position={[0, ARROW_SHAFT_LEN * 0.5, 0]} renderOrder={22}>
              <cylinderGeometry args={[0.011, 0.011, ARROW_SHAFT_LEN, 14]} />
              <meshStandardMaterial
                color={arrowColor}
                emissive={arrowEmissive}
                emissiveIntensity={0.85}
                roughness={0.28}
                depthTest={false}
              />
            </mesh>

            <mesh
              position={[0, ARROW_SHAFT_LEN + ARROW_HEAD_LEN * 0.5, 0]}
              renderOrder={23}
              onPointerDown={(e) => beginArrowDrag(e, idx)}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredId('force_arrow');
                if (!dragInfoRef.current) document.body.style.cursor = 'grab';
              }}
              onPointerOut={() => {
                setHoveredId((prev) => (prev === 'force_arrow' ? null : prev));
                if (!dragInfoRef.current) document.body.style.cursor = 'auto';
              }}
            >
              <coneGeometry args={[0.036, ARROW_HEAD_LEN, 18]} />
              <meshStandardMaterial
                color={arrowColor}
                emissive={arrowEmissive}
                emissiveIntensity={isArrowActive ? 1.3 : 0.95}
                roughness={0.22}
                depthTest={false}
              />
            </mesh>

            <mesh
              position={[0, ARROW_TOTAL_LEN + 0.015, 0]}
              renderOrder={24}
              onPointerDown={(e) => beginArrowDrag(e, idx)}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredId('force_arrow');
                if (!dragInfoRef.current) document.body.style.cursor = 'grab';
              }}
              onPointerOut={() => {
                setHoveredId((prev) => (prev === 'force_arrow' ? null : prev));
                if (!dragInfoRef.current) document.body.style.cursor = 'auto';
              }}
            >
              <sphereGeometry args={[isArrowActive || isArrowHovered ? 0.036 : 0.028, 18, 18]} />
              <meshStandardMaterial
                color={arrowColor}
                emissive={arrowEmissive}
                emissiveIntensity={1.25}
                roughness={0.18}
                depthTest={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
