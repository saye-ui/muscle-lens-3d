import type { ElbowResult } from '../engine/elbowMechanics';
import { create } from 'zustand';
import {
  EXERCISES,
  filterExercises,
  getExerciseById,
  getExercisesByMuscle,
  MUSCLE_BY_ID,
} from '../data/catalog';
import {
  clampJointPose,
  createBodyPosturePreset,
  createNeutralJointPose,
  createRestFreePose,
  createVirtualSkeleton,
  groundJointPoseToFloor,
  JOINT_DEG_LIMITS,
  ROM_LIMITS,
  solveHandleDragIntoJointPose,
} from '../engine/ikController';
import type {
  AnalysisViewMode,
  AppMode,
  BodyPosturePreset,
  CameraPreset,
  FreePoseConfig,
  IkHandleId,
  JointAngleKey,
  JointPoseAngles,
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

const MIRROR_ANGLE_PAIR: Partial<Record<JointAngleKey, JointAngleKey>> = {
  leftArmPitchDeg: 'rightArmPitchDeg',
  rightArmPitchDeg: 'leftArmPitchDeg',
  leftArmYawDeg: 'rightArmYawDeg',
  rightArmYawDeg: 'leftArmYawDeg',
  leftArmAbdDeg: 'rightArmAbdDeg',
  rightArmAbdDeg: 'leftArmAbdDeg',
  leftElbowFlexDeg: 'rightElbowFlexDeg',
  rightElbowFlexDeg: 'leftElbowFlexDeg',
  leftHipFlexDeg: 'rightHipFlexDeg',
  rightHipFlexDeg: 'leftHipFlexDeg',
  leftHipYawDeg: 'rightHipYawDeg',
  rightHipYawDeg: 'leftHipYawDeg',
  leftHipAbdDeg: 'rightHipAbdDeg',
  rightHipAbdDeg: 'leftHipAbdDeg',
  leftKneeFlexDeg: 'rightKneeFlexDeg',
  rightKneeFlexDeg: 'leftKneeFlexDeg',
  leftAnkleDeg: 'rightAnkleDeg',
  rightAnkleDeg: 'leftAnkleDeg',
};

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
  showLineOfPull: boolean;
  bulgeIntensity: number;

  // Camera
  cameraPreset: CameraPreset;
  cameraRequestNonce: number;

  // Free Pose IK/FK & External Load State
  freePose: FreePoseConfig;
  activeDragHandle: DragTargetId;
  poseImportNonce: number;

  // Real-time Biomechanics Readouts
  elbows: ElbowResult[];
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
  setShowLineOfPull: (show: boolean) => void;
  setBulgeIntensity: (intensity: number) => void;

  setCameraPreset: (preset: CameraPreset) => void;
  setValidationReport: (report: MeshValidationReport) => void;

  // Free Pose Unified FK + IK Actions
  commitSolvedPose: (jointPose: JointPoseAngles, pinFeet?: boolean) => void;
  dragIkHandleHeadless: (handleId: IkHandleId, position: Vec3Tuple) => void;
  applyFreePoseSnapshot: (pose: FreePoseConfig) => void;
  setJointAngle: (key: JointAngleKey, deg: number) => void;
  nudgeJointAngle: (key: JointAngleKey, deltaDeg: number) => void;
  setHipsHeight: (y: number) => void;
  setRootHeight: (y: number) => void;
  applyBodyPosturePreset: (posture: BodyPosturePreset) => void;
  autoGroundFreePose: () => void;
  setMirrorMode: (mirror: boolean) => void;
  setPinFeet: (pin: boolean) => void;
  setShowMidLimbHandles: (show: boolean) => void;
  setExternalForce: (newtons:number) => void;
  setLoadPoint: (point: LoadPointId) => void;
  setForceDirection: (dir: Vec3Tuple) => void;
  resetFreePose: () => void;
  requestImportCurrentExercisePose: () => void;
  setActiveDragHandle: (handle: DragTargetId) => void;
  setLiveAnalysis: (
    activations: LiveMuscleActivation[],
    stretches: LiveMuscleStretch[],
    elbows: ElbowResult[],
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
  showLineOfPull: true,
  bulgeIntensity: 1.0,

  cameraPreset: initialExercise.defaultCamera,
  cameraRequestNonce: 0,

  freePose: createRestFreePose(),
  activeDragHandle: null,
  poseImportNonce: 0,

  elbows: [],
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

  setShowLineOfPull: (showLineOfPull) => set({ showLineOfPull }),

  setBulgeIntensity: (intensity) => {
    const clamped = clamp(intensity, 0, 1.8);
    set({ bulgeIntensity: clamped });
  },

  setCameraPreset: (preset) =>
    set((state) => ({
      cameraPreset: preset,
      cameraRequestNonce: state.cameraRequestNonce + 1,
    })),

  setValidationReport: (report) => set({ validationReport: report }),

  commitSolvedPose: (jointPose, pinFeet) =>
    set((state) => ({
      freePose: {
        ...state.freePose,
        jointPose: clampJointPose(jointPose),
        pinFeet: pinFeet ?? state.freePose.pinFeet,
      },
    })),

  dragIkHandleHeadless: (handleId, position) => {
    const { freePose } = get();
    const { bones } = createVirtualSkeleton();
    const solved = solveHandleDragIntoJointPose(
      bones,
      freePose.jointPose,
      handleId,
      position,
      freePose.mirrorMode,
      freePose.pinFeet,
    );
    set((state) => ({
      freePose: {
        ...state.freePose,
        jointPose: solved.jointPose,
        pinFeet: solved.pinFeet,
      },
    }));
  },

  applyFreePoseSnapshot: (pose) => set({ freePose: pose }),

  setJointAngle: (key, deg) =>
    set((state) => {
      const [min, max] = JOINT_DEG_LIMITS[key];
      const clampedDeg = clamp(deg, min, max);
      const nextPose: JointPoseAngles = {
        ...state.freePose.jointPose,
        [key]: clampedDeg,
      };
      if (state.freePose.mirrorMode) {
        const pair = MIRROR_ANGLE_PAIR[key];
        if (pair) {
          nextPose[pair] = clampedDeg;
        }
      }
      return {
        freePose: {
          ...state.freePose,
          jointPose: nextPose,
        },
      };
    }),

  nudgeJointAngle: (key, deltaDeg) => {
    const current = get().freePose.jointPose[key];
    get().setJointAngle(key, Math.round(current + deltaDeg));
  },

  setHipsHeight: (y) =>
    set((state) => ({
      freePose: {
        ...state.freePose,
        jointPose: {
          ...state.freePose.jointPose,
          hipsPos: [
            state.freePose.jointPose.hipsPos[0],
            clamp(y, ROM_LIMITS.hipsPosY[0], ROM_LIMITS.hipsPosY[1]),
            state.freePose.jointPose.hipsPos[2],
          ],
        },
      },
    })),

  setRootHeight: (y) =>
    set((state) => ({
      freePose: {
        ...state.freePose,
        jointPose: {
          ...state.freePose.jointPose,
          rootPos: [
            state.freePose.jointPose.rootPos[0],
            clamp(y, ROM_LIMITS.rootPosY[0], ROM_LIMITS.rootPosY[1]),
            state.freePose.jointPose.rootPos[2],
          ],
        },
      },
    })),

  applyBodyPosturePreset: (posture) => {
    const preset = createBodyPosturePreset(posture);
    set((state) => ({
      freePose: {
        ...state.freePose,
        ...preset,
        jointPose: preset.jointPose ?? state.freePose.jointPose,
      },
    }));
  },

  autoGroundFreePose: () => {
    const { freePose } = get();
    const { bones } = createVirtualSkeleton();
    const grounded = groundJointPoseToFloor(bones, freePose.jointPose);
    set((state) => ({
      freePose: {
        ...state.freePose,
        jointPose: grounded,
      },
    }));
  },

  setMirrorMode: (mirrorMode) =>
    set((state) => ({
      freePose: { ...state.freePose, mirrorMode },
    })),

  setPinFeet: (pinFeet) =>
    set((state) => ({
      freePose: { ...state.freePose, pinFeet },
    })),

  setShowMidLimbHandles: (showMidLimbHandles) =>
    set((state) => ({
      freePose: { ...state.freePose, showMidLimbHandles },
    })),

  setExternalForce: (newtons) => set(state => ({
    freePose: {...state.freePose, externalForceN: Math.max(0,Math.min(300,newtons))},
  })),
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
        ...state.freePose,
        jointPose: createNeutralJointPose(),
        pinFeet: true,
      },
    })),

  requestImportCurrentExercisePose: () =>
    set((state) => ({
      poseImportNonce: state.poseImportNonce + 1,
    })),

  setActiveDragHandle: (activeDragHandle) => set({ activeDragHandle }),

  setLiveAnalysis: (liveActivations, liveStretches, elbows) => set({ liveActivations, liveStretches, elbows }),
}));
