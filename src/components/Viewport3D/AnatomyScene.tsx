import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { getExerciseById, getPhaseAtProgress, MUSCLES } from '../../data/catalog';
import {
  getSharedGLTFLoader,
  loadExerciseAnimationClip,
  normalizeAnimationClip,
} from '../../engine/animationLoader';
import { syncAnatomyMaterials } from '../../engine/materialController';
import { indexAndValidateScene, type IndexedAnatomyScene } from '../../engine/meshValidator';
import { useAppStore } from '../../store/useAppStore';

const MAIN_MODEL_URL = '/models/human_muscles_v1.glb';
const BASE_CYCLES_PER_SECOND = 0.28;

interface AnatomySceneProps {
  onStatusChange?: (status: { loading: boolean; error: string | null }) => void;
}

export function AnatomyScene({ onStatusChange }: AnatomySceneProps) {
  const [modelRoot, setModelRoot] = useState<THREE.Group | null>(null);
  const indexedRef = useRef<IndexedAnatomyScene | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionRef = useRef<THREE.AnimationAction | null>(null);
  const clipDurationRef = useRef<number>(1);

  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const setHoveredMuscle = useAppStore((s) => s.setHoveredMuscle);
  const selectMuscle = useAppStore((s) => s.selectMuscle);
  const setValidationReport = useAppStore((s) => s.setValidationReport);

  // 1. Load Draco-compressed main musculoskeletal GLB once
  useEffect(() => {
    let cancelled = false;
    onStatusChange?.({ loading: true, error: null });

    const loader = getSharedGLTFLoader();
    loader.load(
      MAIN_MODEL_URL,
      (gltf) => {
        if (cancelled) return;
        const root = gltf.scene;
        const indexed = indexAndValidateScene(
          root,
          MUSCLES.map((m) => m.id),
        );
        indexedRef.current = indexed;
        setValidationReport(indexed.report);

        const mixer = new THREE.AnimationMixer(root);
        mixerRef.current = mixer;
        setModelRoot(root);
        onStatusChange?.({ loading: false, error: null });
      },
      undefined,
      (err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : '无法加载主 3D 解剖模型';
        onStatusChange?.({ loading: false, error: message });
      },
    );

    return () => {
      cancelled = true;
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      actionRef.current = null;
    };
  }, [onStatusChange, setValidationReport]);

  // 2. Lazy-load & bind separate pure-skeleton animation GLB whenever exercise changes
  useEffect(() => {
    const root = modelRoot;
    const mixer = mixerRef.current;
    if (!root || !mixer) return;

    const exercise = getExerciseById(currentExerciseId);
    let cancelled = false;
    onStatusChange?.({ loading: true, error: null });

    loadExerciseAnimationClip(exercise.animationFile)
      .then((rawClip) => {
        if (cancelled) return;
        const normalizedClip = normalizeAnimationClip(rawClip, root);
        mixer.stopAllAction();
        const action = mixer.clipAction(normalizedClip);
        action.reset();
        action.play();
        action.paused = false;

        actionRef.current = action;
        clipDurationRef.current = normalizedClip.duration > 0 ? normalizedClip.duration : 1;

        const initialPhase = useAppStore.getState().phase;
        mixer.setTime(initialPhase * clipDurationRef.current);
        onStatusChange?.({ loading: false, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : `动作轨道加载失败：${exercise.animationFile}`;
        onStatusChange?.({ loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [currentExerciseId, modelRoot, onStatusChange]);

  // 3. Per-frame animation evaluation & material heatmap sync
  useFrame((_, delta) => {
    const indexed = indexedRef.current;
    const mixer = mixerRef.current;
    if (!indexed) return;

    const state = useAppStore.getState();
    let phase = state.phase;

    if (state.isPlaying) {
      const dt = Math.min(delta, 0.05);
      phase = (phase + dt * BASE_CYCLES_PER_SECOND * state.speed) % 1;
      state.setPhase(phase, false);
    }

    if (mixer && actionRef.current) {
      mixer.setTime(phase * clipDurationRef.current);
    }

    const exercise = getExerciseById(state.currentExerciseId);
    const activePhase = getPhaseAtProgress(exercise, phase);
    const pulseFactor = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);

    syncAnatomyMaterials(indexed, {
      exercise,
      contractionType: activePhase.type,
      hoveredMuscleId: state.hoveredMuscleId,
      selectedMuscleId: state.selectedMuscleId,
      showSkeleton: state.showSkeleton,
      hideInactiveMuscles: state.hideInactiveMuscles,
      inactiveOpacity: state.inactiveOpacity,
      pulseFactor,
    });
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    const muscleId = e.object.userData?.muscleId as string | undefined;
    if (!muscleId) return;
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    setHoveredMuscle(muscleId);
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    const muscleId = e.object.userData?.muscleId as string | undefined;
    if (!muscleId) return;
    e.stopPropagation();
    document.body.style.cursor = 'auto';
    if (useAppStore.getState().hoveredMuscleId === muscleId) {
      setHoveredMuscle(null);
    }
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    const muscleId = e.object.userData?.muscleId as string | undefined;
    if (!muscleId) return;
    e.stopPropagation();
    selectMuscle(muscleId, false);
  };

  return (
    <>
      {/* Dark Anatomy Studio Lighting Rig */}
      <hemisphereLight args={['#c8dcff', '#0b1220', 0.78]} />

      <directionalLight
        position={[3.6, 6.2, 4.4]}
        intensity={1.38}
        color="#f8fafc"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={0.5}
        shadow-camera-far={16}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.5}
        shadow-camera-bottom={-2.5}
        shadow-bias={-0.0005}
      />

      {/* Cool cyan rim light for dark studio silhouette separation */}
      <directionalLight position={[-4.2, 3.8, -4.0]} intensity={0.72} color="#7dd3fc" />

      {/* Subtle warm fill light */}
      <directionalLight position={[2.8, 1.8, -2.5]} intensity={0.28} color="#fde68a" />

      {/* Studio Floor Plinth */}
      <group position={[0, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[2.5, 64]} />
          <meshStandardMaterial color="#0b1324" roughness={0.86} metalness={0.14} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <ringGeometry args={[1.15, 1.175, 64]} />
          <meshBasicMaterial color="#1e293b" transparent opacity={0.65} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <ringGeometry args={[1.95, 1.97, 64]} />
          <meshBasicMaterial color="#1e293b" transparent opacity={0.4} />
        </mesh>
      </group>

      {modelRoot && (
        <primitive
          object={modelRoot}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
          onClick={handleClick}
        />
      )}
    </>
  );
}
