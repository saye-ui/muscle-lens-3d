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
const CROSSFADE_DURATION_SEC = 0.26;

interface AnatomySceneProps {
  onStatusChange?: (status: { loading: boolean; error: string | null }) => void;
}

function findPickableMuscleId(intersections: THREE.Intersection[]): string | null {
  for (const hit of intersections) {
    const obj = hit.object;
    if (!obj.visible) continue;
    if (obj.userData?.raycastDisabled) continue;
    const muscleId = obj.userData?.muscleId as string | undefined;
    if (muscleId) return muscleId;
  }
  return null;
}

export function AnatomyScene({ onStatusChange }: AnatomySceneProps) {
  const [modelRoot, setModelRoot] = useState<THREE.Group | null>(null);
  const indexedRef = useRef<IndexedAnatomyScene | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const prevActionRef = useRef<THREE.AnimationAction | null>(null);
  const prevFrozenTimeRef = useRef<number>(0);
  const crossfadeElapsedRef = useRef<number>(CROSSFADE_DURATION_SEC);
  const clipDurationRef = useRef<number>(1);

  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const setHoveredMuscle = useAppStore((s) => s.setHoveredMuscle);
  const selectMuscle = useAppStore((s) => s.selectMuscle);
  const setValidationReport = useAppStore((s) => s.setValidationReport);

  // 1. Load main musculoskeletal GLB once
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
      activeActionRef.current = null;
      prevActionRef.current = null;
    };
  }, [onStatusChange, setValidationReport]);

  // 2. Lazy-load & crossfade separate pure-skeleton animation GLB whenever exercise changes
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

        // Retire any older crossfade source before moving current active action into prev slot
        if (prevActionRef.current && prevActionRef.current !== activeActionRef.current) {
          prevActionRef.current.stop();
        }

        const previous = activeActionRef.current;
        const nextAction = mixer.clipAction(normalizedClip);
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.play();
        nextAction.paused = false;

        if (previous && previous !== nextAction) {
          prevActionRef.current = previous;
          prevFrozenTimeRef.current = previous.time;
          crossfadeElapsedRef.current = 0;
          previous.setEffectiveWeight(1);
          nextAction.setEffectiveWeight(0);
        } else {
          prevActionRef.current = null;
          crossfadeElapsedRef.current = CROSSFADE_DURATION_SEC;
          nextAction.setEffectiveWeight(1);
        }

        activeActionRef.current = nextAction;
        clipDurationRef.current = normalizedClip.duration > 0 ? normalizedClip.duration : 1;

        const initialPhase = useAppStore.getState().phase;
        nextAction.time = initialPhase * clipDurationRef.current;
        mixer.update(0);
        onStatusChange?.({ loading: false, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : `动作轨道加载失败：${exercise.animationFile}`;
        onStatusChange?.({ loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [currentExerciseId, modelRoot, onStatusChange]);

  // 3. Per-frame animation evaluation (with CrossFade) & material heatmap sync
  useFrame((_, delta) => {
    const indexed = indexedRef.current;
    const mixer = mixerRef.current;
    if (!indexed) return;

    const state = useAppStore.getState();
    const dt = Math.min(delta, 0.05);
    let phase = state.phase;

    if (state.isPlaying) {
      phase = (phase + dt * BASE_CYCLES_PER_SECOND * state.speed) % 1;
      state.setPhase(phase, false);
    }

    const activeAction = activeActionRef.current;
    if (mixer && activeAction) {
      activeAction.time = phase * clipDurationRef.current;

      const prevAction = prevActionRef.current;
      if (prevAction && state.isPlaying && crossfadeElapsedRef.current < CROSSFADE_DURATION_SEC) {
        crossfadeElapsedRef.current = Math.min(
          CROSSFADE_DURATION_SEC,
          crossfadeElapsedRef.current + dt,
        );
        const alpha = crossfadeElapsedRef.current / CROSSFADE_DURATION_SEC;
        prevAction.time = prevFrozenTimeRef.current;
        prevAction.setEffectiveWeight(1 - alpha);
        activeAction.setEffectiveWeight(alpha);

        if (alpha >= 1) {
          prevAction.stop();
          prevActionRef.current = null;
          activeAction.setEffectiveWeight(1);
        }
      } else if (prevAction) {
        prevAction.stop();
        prevActionRef.current = null;
        activeAction.setEffectiveWeight(1);
      }

      mixer.update(0);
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
      boneOpacity: state.boneOpacity,
      hideInactiveMuscles: state.hideInactiveMuscles,
      peelSuperficial: state.peelSuperficial,
      inactiveOpacity: state.inactiveOpacity,
      pulseFactor,
    });
  });

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    const muscleId = findPickableMuscleId(e.intersections);
    if (muscleId) {
      e.stopPropagation();
      document.body.style.cursor = 'pointer';
      if (useAppStore.getState().hoveredMuscleId !== muscleId) {
        setHoveredMuscle(muscleId);
      }
    } else {
      document.body.style.cursor = 'auto';
      if (useAppStore.getState().hoveredMuscleId !== null) {
        setHoveredMuscle(null);
      }
    }
  };

  const handlePointerOut = () => {
    document.body.style.cursor = 'auto';
    if (useAppStore.getState().hoveredMuscleId !== null) {
      setHoveredMuscle(null);
    }
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    const muscleId = findPickableMuscleId(e.intersections);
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
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
          onClick={handleClick}
        />
      )}
    </>
  );
}
