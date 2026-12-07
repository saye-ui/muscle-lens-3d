import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useAppStore } from '../../store/useAppStore';
import type { CameraPreset } from '../../types/anatomy';

const CAMERA_PRESET_POSITIONS: Record<
  CameraPreset,
  { position: [number, number, number]; target: [number, number, number] }
> = {
  front: { position: [0, 1.08, 3.85], target: [0, 0.96, 0] },
  back: { position: [0, 1.08, -3.85], target: [0, 0.96, 0] },
  side: { position: [3.9, 1.06, 0], target: [0, 0.96, 0] },
  iso: { position: [2.15, 1.52, 3.45], target: [0, 0.96, 0] },
};

const PAN_BOUNDS = {
  minX: -0.85,
  maxX: 0.85,
  minY: 0.15,
  maxY: 1.78,
  minZ: -0.85,
  maxZ: 0.85,
};

export function CameraRig() {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraRequestNonce = useAppStore((s) => s.cameraRequestNonce);
  const isDraggingGizmo = useAppStore((s) => s.activeDragHandle !== null);

  const isTransitioningRef = useRef(false);
  const targetPosRef = useRef(new THREE.Vector3(...CAMERA_PRESET_POSITIONS.iso.position));
  const targetLookRef = useRef(new THREE.Vector3(...CAMERA_PRESET_POSITIONS.iso.target));

  useEffect(() => {
    const preset = CAMERA_PRESET_POSITIONS[cameraPreset] ?? CAMERA_PRESET_POSITIONS.iso;
    targetPosRef.current.set(...preset.position);
    targetLookRef.current.set(...preset.target);
    isTransitioningRef.current = true;
  }, [cameraPreset, cameraRequestNonce]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (isTransitioningRef.current && !isDraggingGizmo) {
      const alpha = 1 - Math.exp(-Math.min(delta, 0.05) * 7.5);
      camera.position.lerp(targetPosRef.current, alpha);
      controls.target.lerp(targetLookRef.current, alpha);

      if (
        camera.position.distanceTo(targetPosRef.current) < 0.012 &&
        controls.target.distanceTo(targetLookRef.current) < 0.012
      ) {
        camera.position.copy(targetPosRef.current);
        controls.target.copy(targetLookRef.current);
        isTransitioningRef.current = false;
      }
    }

    // Clamp screen-space pan so the model always stays within view when panning vertically/horizontally
    const prevX = controls.target.x;
    const prevY = controls.target.y;
    const prevZ = controls.target.z;
    controls.target.x = THREE.MathUtils.clamp(prevX, PAN_BOUNDS.minX, PAN_BOUNDS.maxX);
    controls.target.y = THREE.MathUtils.clamp(prevY, PAN_BOUNDS.minY, PAN_BOUNDS.maxY);
    controls.target.z = THREE.MathUtils.clamp(prevZ, PAN_BOUNDS.minZ, PAN_BOUNDS.maxZ);
    camera.position.x += controls.target.x - prevX;
    camera.position.y += controls.target.y - prevY;
    camera.position.z += controls.target.z - prevZ;

    controls.update();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!isDraggingGizmo}
      enableDamping
      dampingFactor={0.08}
      enablePan
      screenSpacePanning
      panSpeed={0.85}
      minDistance={1.5}
      maxDistance={6.2}
      minPolarAngle={0.2}
      maxPolarAngle={Math.PI * 0.82}
      target={[0, 0.96, 0]}
      onStart={() => {
        isTransitioningRef.current = false;
      }}
    />
  );
}
