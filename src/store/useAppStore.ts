import { create } from 'zustand';
import {
  EXERCISES,
  filterExercises,
  getExerciseById,
  getExercisesByMuscle,
  MUSCLE_BY_ID,
} from '../data/catalog';
import {
  createRestFreePose,
  FOOT_SOLE_HEIGHT,
  ROM_LIMITS,
} from '../engine/ikController';
import type {
  AnalysisViewMode,
  AppMode,
  CameraPreset,
  FreePoseConfig,
  IkHandleId,
  LiveMuscleActivation,
  LiveMuscleStretch,
  LoadPointId,
  MeshValidationReport,
  PatternGroup,
  PlaybackSpeed,
  Vec3Tuple,
  WeightDisplayMode,
} from '../types/anatomy';

export type DragTargetId = IkHandleId | 'force_arrow' | null;

interface AppState {
  // Core Mode & Analysis Views (Iteration 3)
  appMode: AppMode;
  analysisViewMode: AnalysisViewMode;
  weightDisplayMode: WeightDisplayMode;

  // Preset Exercise State
  currentExerciseId: string;
  patternGroup: PatternGroup;
  filterMuscleId: string | null;
  hoveredMuscleId: string | null;
  selectedMuscleId: string | null;

  isPlaying: boolean;
  speed: PlaybackSpeed;
  phase: number;

  // Rendering Layer Controls
  showSkeleton: boolean;
  boneOpacity: number;
  hideInactiveMuscles: boolean;
  peelSuperficial: boolean;
  autoPeeledForDeep: boolean;
  inactiveOpacity: number;

  // Camera
  cameraPreset: CameraPreset;
  cameraRequestNonce: number;

  // Free Pose IK & External Load State
  freePose: FreePoseConfig;
  activeDragHandle: DragTargetId;
  poseImportNonce: number;

  // Real-time Biomechanics Readouts
  liveActivations: LiveMuscleActivation[];
  liveStretches: LiveMuscleStretch[];

  validationReport: MeshValidationReport | null;

  // Mode Actions
  setAppMode: (mode: AppMode) => void;
  setAnalysisViewMode: (mode: AnalysisViewMode) => void;
  setWeightDisplayMode: (mode: WeightDisplayMode) => void;

  // Exercise Actions
  selectExercise: (exerciseId: string) => void;
  setPatternGroup: (group: PatternGroup) => void;
  setFilterMuscle: (muscleId: string | null) => void;
  setHoveredMuscle: (muscleId: string | null) => void;
  selectMuscle: (muscleId: string | null, focusCamera?: boolean) => void;

  togglePlaying: () => void;
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  setPhase: (phase: number, pausePlayback?: boolean) => void;

  setShowSkeleton: (show: boolean) => void;
  setBoneOpacity: (opacity: number) => void;
  setHideInactiveMuscles: (hide: boolean) => void;
  setPeelSuperficial: (peel: boolean) => void;
  setInactiveOpacity: (opacity: number) => void;

  setCameraPreset: (preset: CameraPreset) => void;
  setValidationReport: (report: MeshValidationReport) => void;

  // Free Pose IK & Load Actions
  updateIkTarget: (handleId: IkHandleId, position: Vec3Tuple) => void;
  applyFreePoseSnapshot: (pose: FreePoseConfig) => void;
  setTorsoPitchDeg: (deg: number) => void;
  setSpineFlexDeg: (deg: number) => void;
  setMirrorMode: (mirror: boolean) => void;
  setPinFeet: (pin: boolean) => void;
  setLoadPoint: (point: LoadPointId) => void;
  setForceDirection: (dir: Vec3Tuple) => void;
  resetFreePose: () => void;
  requestImportCurrentExercisePose: () => void;
  setActiveDragHandle: (handle: DragTargetId) => void;
  setLiveAnalysis: (
    activations: LiveMuscleActivation[],
    stretches: LiveMuscleStretch[],
  ) => void;
}

const initialExercise = EXERCISES[0];
if (!initialExercise) {
  throw new Error('At least one exercise must be configured in exercises.json');
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const useAppStore = create<AppState>((set, get) => ({
  appMode: 'preset',
  analysisViewMode: 'activation',
  weightDisplayMode: 'static',

  currentExerciseId: initialExercise.id,
  patternGroup: 'all',
  filterMuscleId: null,
  hoveredMuscleId: null,
  selectedMuscleId: null,

  isPlaying: true,
  speed: 1,
  phase: 0,

  showSkeleton: true,
  boneOpacity: 0.55,
  hideInactiveMuscles: false,
  peelSuperficial: false,
  autoPeeledForDeep: false,
  inactiveOpacity: 0.18,

  cameraPreset: initialExercise.defaultCamera,
  cameraRequestNonce: 0,

  freePose: createRestFreePose(),
  activeDragHandle: null,
  poseImportNonce: 0,

  liveActivations: [],
  liveStretches: [],

  validationReport: null,

  setAppMode: (mode) =>
    set((state) => {
      if (state.appMode === mode) return state;
      if (mode === 'free_pose') {
        return {
          appMode: 'free_pose',
          isPlaying: false,
          activeDragHandle: null,
          poseImportNonce: state.poseImportNonce + 1,
        };
      }
      return {
        appMode: 'preset',
        activeDragHandle: null,
      };
    }),

  setAnalysisViewMode: (analysisViewMode) => set({ analysisViewMode }),

  setWeightDisplayMode: (weightDisplayMode) => set({ weightDisplayMode }),

  selectExercise: (exerciseId) => {
    const exercise = getExerciseById(exerciseId);
    set((state) => ({
      appMode: 'preset',
      currentExerciseId: exercise.id,
      phase: 0,
      selectedMuscleId: null,
      hoveredMuscleId: null,
      peelSuperficial: state.autoPeeledForDeep ? false : state.peelSuperficial,
      autoPeeledForDeep: false,
      cameraPreset: exercise.defaultCamera,
      cameraRequestNonce: state.cameraRequestNonce + 1,
    }));
  },

  setPatternGroup: (group) => {
    const state = get();
    const matches = filterExercises(group, state.filterMuscleId);
    const currentStillMatches = matches.some((ex) => ex.id === state.currentExerciseId);
    const nextExercise = currentStillMatches
      ? getExerciseById(state.currentExerciseId)
      : matches[0];

    set((prev) => ({
      patternGroup: group,
      selectedMuscleId: currentStillMatches ? prev.selectedMuscleId : null,
      peelSuperficial:
        !currentStillMatches && prev.autoPeeledForDeep ? false : prev.peelSuperficial,
      autoPeeledForDeep: !currentStillMatches ? false : prev.autoPeeledForDeep,
      currentExerciseId: nextExercise ? nextExercise.id : prev.currentExerciseId,
      phase: currentStillMatches ? prev.phase : 0,
      cameraPreset: nextExercise ? nextExercise.defaultCamera : prev.cameraPreset,
      cameraRequestNonce: currentStillMatches
        ? prev.cameraRequestNonce
        : prev.cameraRequestNonce + 1,
    }));
  },

  setFilterMuscle: (muscleId) => {
    if (!muscleId) {
      set({ filterMuscleId: null });
      return;
    }
    const matches = getExercisesByMuscle(muscleId);
    const currentId = get().currentExerciseId;
    const currentStillMatches = matches.some((ex) => ex.id === currentId);
    const nextExercise = currentStillMatches ? getExerciseById(currentId) : matches[0];

    set((state) => ({
      appMode: 'preset',
      patternGroup: 'all',
      filterMuscleId: muscleId,
      selectedMuscleId: null,
      peelSuperficial: state.autoPeeledForDeep ? false : state.peelSuperficial,
      autoPeeledForDeep: false,
      currentExerciseId: nextExercise ? nextExercise.id : state.currentExerciseId,
      phase: currentStillMatches ? state.phase : 0,
      cameraPreset: nextExercise ? nextExercise.defaultCamera : state.cameraPreset,
      cameraRequestNonce: currentStillMatches
        ? state.cameraRequestNonce
        : state.cameraRequestNonce + 1,
    }));
  },

  setHoveredMuscle: (muscleId) => set({ hoveredMuscleId: muscleId }),

  selectMuscle: (muscleId, focusCamera = false) => {
    if (!muscleId) {
      set((state) => ({
        selectedMuscleId: null,
        peelSuperficial: state.autoPeeledForDeep ? false : state.peelSuperficial,
        autoPeeledForDeep: false,
      }));
      return;
    }
    const muscle = MUSCLE_BY_ID[muscleId];
    set((state) => {
      let nextPeel = state.peelSuperficial;
      let nextAutoPeeled = state.autoPeeledForDeep;

      if (focusCamera && muscle) {
        if (muscle.layer === 'deep') {
          if (!state.peelSuperficial) {
            nextPeel = true;
            nextAutoPeeled = true;
          }
        } else {
          // Clicking a superficial muscle card must restore superficial rendering so it is visible
          nextPeel = false;
          nextAutoPeeled = false;
        }
      }

      return {
        selectedMuscleId: muscleId,
        peelSuperficial: nextPeel,
        autoPeeledForDeep: nextAutoPeeled,
        cameraPreset: focusCamera && muscle ? muscle.defaultCamera : state.cameraPreset,
        cameraRequestNonce:
          focusCamera && muscle ? state.cameraRequestNonce + 1 : state.cameraRequestNonce,
      };
    });
  },

  togglePlaying: () => set((state) => ({ isPlaying: !state.isPlaying })),

  setPlaying: (playing) => set({ isPlaying: playing }),

  setSpeed: (speed) => set({ speed }),

  setPhase: (phase, pausePlayback = false) => {
    const normalized = ((phase % 1) + 1) % 1;
    const clamped = phase === 1 ? 1 : normalized;
    set((state) => ({
      phase: clamped,
      isPlaying: pausePlayback ? false : state.isPlaying,
    }));
  },

  setShowSkeleton: (show) => set({ showSkeleton: show }),

  setBoneOpacity: (opacity) => {
    const clamped = clamp(opacity, 0.1, 1.0);
    set({ boneOpacity: clamped });
  },

  setHideInactiveMuscles: (hide) => set({ hideInactiveMuscles: hide }),

  setPeelSuperficial: (peel) => set({ peelSuperficial: peel, autoPeeledForDeep: false }),

  setInactiveOpacity: (opacity) => {
    const clamped = clamp(opacity, 0, 0.45);
    set({ inactiveOpacity: clamped });
  },

  setCameraPreset: (preset) =>
    set((state) => ({
      cameraPreset: preset,
      cameraRequestNonce: state.cameraRequestNonce + 1,
    })),

  setValidationReport: (report) => set({ validationReport: report }),

  updateIkTarget: (handleId, position) =>
    set((state) => {
      const nextTargets = { ...state.freePose.targets };
      let nextPinFeet = state.freePose.pinFeet;

      if (handleId === 'hips') {
        const clampedHips: Vec3Tuple = [
          clamp(position[0], ROM_LIMITS.hipsPosX[0], ROM_LIMITS.hipsPosX[1]),
          clamp(position[1], ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
          clamp(position[2], ROM_LIMITS.hipsPosZ[0], ROM_LIMITS.hipsPosZ[1]),
        ];
        const dx = clampedHips[0] - state.freePose.targets.hips[0];
        const dy = clampedHips[1] - state.freePose.targets.hips[1];
        const dz = clampedHips[2] - state.freePose.targets.hips[2];
        nextTargets.hips = clampedHips;
        // Translate hands along with pelvis so lowering into a squat doesn't leave arms pinned overhead
        nextTargets.leftHand = [
          nextTargets.leftHand[0] + dx,
          nextTargets.leftHand[1] + dy,
          nextTargets.leftHand[2] + dz,
        ];
        nextTargets.rightHand = [
          nextTargets.rightHand[0] + dx,
          nextTargets.rightHand[1] + dy,
          nextTargets.rightHand[2] + dz,
        ];
      } else {
        const isFoot = handleId === 'leftFoot' || handleId === 'rightFoot';
        const clampedPos: Vec3Tuple = [
          clamp(position[0], -1.1, 1.1),
          clamp(position[1], isFoot ? FOOT_SOLE_HEIGHT : 0.12, 2.25),
          clamp(position[2], -0.95, 1.1),
        ];

        if (isFoot && clampedPos[1] > FOOT_SOLE_HEIGHT + 0.03) {
          nextPinFeet = false;
        }

        nextTargets[handleId] = clampedPos;

        if (state.freePose.mirrorMode) {
          const mirrorMap: Partial<Record<IkHandleId, IkHandleId>> = {
            leftHand: 'rightHand',
            rightHand: 'leftHand',
            leftFoot: 'rightFoot',
            rightFoot: 'leftFoot',
          };
          const counterpart = mirrorMap[handleId];
          if (counterpart) {
            nextTargets[counterpart] = [-clampedPos[0], clampedPos[1], clampedPos[2]];
          }
        }
      }

      return {
        freePose: {
          ...state.freePose,
          pinFeet: nextPinFeet,
          targets: nextTargets,
        },
      };
    }),

  applyFreePoseSnapshot: (pose) => set({ freePose: pose }),

  setTorsoPitchDeg: (deg) =>
    set((state) => ({
      freePose: {
        ...state.freePose,
        torsoPitchDeg: clamp(deg, ROM_LIMITS.torsoPitchDeg[0], ROM_LIMITS.torsoPitchDeg[1]),
      },
    })),

  setSpineFlexDeg: (deg) =>
    set((state) => ({
      freePose: {
        ...state.freePose,
        spineFlexDeg: clamp(deg, ROM_LIMITS.spineFlexDeg[0], ROM_LIMITS.spineFlexDeg[1]),
      },
    })),

  setMirrorMode: (mirrorMode) =>
    set((state) => ({
      freePose: { ...state.freePose, mirrorMode },
    })),

  setPinFeet: (pinFeet) =>
    set((state) => {
      const nextTargets = { ...state.freePose.targets };
      if (pinFeet) {
        nextTargets.leftFoot = [
          nextTargets.leftFoot[0],
          FOOT_SOLE_HEIGHT,
          nextTargets.leftFoot[2],
        ];
        nextTargets.rightFoot = [
          nextTargets.rightFoot[0],
          FOOT_SOLE_HEIGHT,
          nextTargets.rightFoot[2],
        ];
      }
      return {
        freePose: {
          ...state.freePose,
          pinFeet,
          targets: nextTargets,
        },
      };
    }),

  setLoadPoint: (loadPoint) =>
    set((state) => ({
      freePose: { ...state.freePose, loadPoint },
    })),

  setForceDirection: (dir) => {
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const norm: Vec3Tuple = len > 1e-5 ? [dir[0] / len, dir[1] / len, dir[2] / len] : [0, -1, 0];
    set((state) => ({
      freePose: { ...state.freePose, forceDirection: norm },
    }));
  },

  resetFreePose: () =>
    set((state) => ({
      freePose: {
        ...createRestFreePose(),
        mirrorMode: state.freePose.mirrorMode,
        loadPoint: state.freePose.loadPoint,
        forceDirection: state.freePose.forceDirection,
      },
    })),

  requestImportCurrentExercisePose: () =>
    set((state) => ({
      poseImportNonce: state.poseImportNonce + 1,
    })),

  setActiveDragHandle: (activeDragHandle) => set({ activeDragHandle }),

  setLiveAnalysis: (liveActivations, liveStretches) => set({ liveActivations, liveStretches }),
}));
