import { create } from 'zustand';
import {
  EXERCISES,
  filterExercises,
  getExerciseById,
  getExercisesByMuscle,
  MUSCLE_BY_ID,
} from '../data/catalog';
import type {
  CameraPreset,
  MeshValidationReport,
  PatternGroup,
  PlaybackSpeed,
} from '../types/anatomy';

interface AppState {
  currentExerciseId: string;
  patternGroup: PatternGroup;
  filterMuscleId: string | null;
  hoveredMuscleId: string | null;
  selectedMuscleId: string | null;

  isPlaying: boolean;
  speed: PlaybackSpeed;
  phase: number;

  showSkeleton: boolean;
  boneOpacity: number;
  hideInactiveMuscles: boolean;
  peelSuperficial: boolean;
  autoPeeledForDeep: boolean;
  inactiveOpacity: number;

  cameraPreset: CameraPreset;
  cameraRequestNonce: number;

  validationReport: MeshValidationReport | null;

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
}

const initialExercise = EXERCISES[0];
if (!initialExercise) {
  throw new Error('At least one exercise must be configured in exercises.json');
}

export const useAppStore = create<AppState>((set, get) => ({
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

  validationReport: null,

  selectExercise: (exerciseId) => {
    const exercise = getExerciseById(exerciseId);
    set((state) => ({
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
    const clamped = Math.max(0.1, Math.min(1.0, opacity));
    set({ boneOpacity: clamped });
  },

  setHideInactiveMuscles: (hide) => set({ hideInactiveMuscles: hide }),

  setPeelSuperficial: (peel) => set({ peelSuperficial: peel, autoPeeledForDeep: false }),

  setInactiveOpacity: (opacity) => {
    const clamped = Math.max(0, Math.min(0.45, opacity));
    set({ inactiveOpacity: clamped });
  },

  setCameraPreset: (preset) =>
    set((state) => ({
      cameraPreset: preset,
      cameraRequestNonce: state.cameraRequestNonce + 1,
    })),

  setValidationReport: (report) => set({ validationReport: report }),
}));
