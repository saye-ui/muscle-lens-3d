export type MuscleRole = 'primary' | 'synergist' | 'stabilizer';

export type MuscleLayer = 'superficial' | 'deep';

export type ContractionType = 'concentric' | 'eccentric' | 'isometric';

export type CameraPreset = 'front' | 'back' | 'side' | 'iso';

export type MuscleCategory = 'chest' | 'shoulders' | 'arms' | 'back' | 'core' | 'legs';

export type PatternGroup = 'all' | 'push' | 'pull' | 'lower' | 'core_isolation';

export type PlaybackSpeed = 0.35 | 0.7 | 1;

export type AppMode = 'preset' | 'free_pose';

export type AnalysisViewMode = 'activation' | 'stretch';

export type WeightDisplayMode = 'static' | 'dynamic';

export type LoadPointId = 'both_hands' | 'left_hand' | 'right_hand' | 'shoulders' | 'pelvis';

export type IkHandleId = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot' | 'hips';

export type Vec3Tuple = [number, number, number];

export type MuscleStretchStatus = 'stretched' | 'shortened' | 'neutral';

export type TorqueDofId =
  | 'shoulder_flex'
  | 'shoulder_ext'
  | 'shoulder_abd'
  | 'shoulder_add'
  | 'shoulder_h_add'
  | 'shoulder_h_abd'
  | 'elbow_flex'
  | 'elbow_ext'
  | 'spine_ext'
  | 'spine_flex'
  | 'spine_lat'
  | 'hip_ext'
  | 'hip_flex'
  | 'hip_abd'
  | 'hip_add'
  | 'knee_ext'
  | 'knee_flex'
  | 'ankle_plantar'
  | 'ankle_dorsi';

export interface MuscleDefinition {
  id: string;
  name: string;
  enName: string;
  category: MuscleCategory;
  categoryLabel: string;
  layer: MuscleLayer;
  defaultCamera: CameraPreset;
  description: string;
}

export interface ExercisePhase {
  range: [number, number];
  id: string;
  label: string;
  type: ContractionType;
}

export interface ExerciseMuscleActivation {
  muscleId: string;
  role: MuscleRole;
  weight: number;
  phaseActions: Record<string, string>;
}

export interface ExerciseDefinition {
  id: string;
  name: string;
  enName: string;
  pattern: string;
  patternGroup: Exclude<PatternGroup, 'all'>;
  patternLabel: string;
  equipment: string;
  animationFile: string;
  defaultCamera: CameraPreset;
  isIsometric: boolean;
  cue: string;
  phases: ExercisePhase[];
  muscles: ExerciseMuscleActivation[];
}

export interface MuscleAnchorDefinition {
  muscleId: string;
  originBone: string;
  originOffset: Vec3Tuple;
  insertionBone: string;
  insertionOffset: Vec3Tuple;
  symmetric: boolean;
}

export interface TorqueRuleEntry {
  muscleId: string;
  factor: number;
  preferredRole: MuscleRole;
  actionLabel: string;
}

export type TorqueRulesTable = Record<TorqueDofId, TorqueRuleEntry[]>;

export interface ExerciseLoadProfile {
  exerciseId: string;
  loadPoint: LoadPointId;
  forceDirection: Vec3Tuple;
  loadMagnitude: number;
  torsoGravityWeight: number;
  gripBias?: 'neutral' | 'supinated' | 'pronated';
}

export interface LiveMuscleStretch {
  muscleId: string;
  strain: number;
  status: MuscleStretchStatus;
  currentLength: number;
  restLength: number;
}

export interface LiveMuscleActivation {
  muscleId: string;
  role: MuscleRole;
  weight: number;
  rawScore: number;
  actionLabel: string;
}

export interface FreePoseConfig {
  targets: Record<IkHandleId, Vec3Tuple>;
  torsoPitchDeg: number;
  spineFlexDeg: number;
  mirrorMode: boolean;
  pinFeet: boolean;
  loadPoint: LoadPointId;
  forceDirection: Vec3Tuple;
}

export interface RoleSummary {
  primary: number;
  synergist: number;
  stabilizer: number;
}

export interface MeshValidationReport {
  matchedMuscleIds: string[];
  missingMuscleIds: string[];
  boneMeshCount: number;
  unmatchedMeshNames: string[];
  totalMeshCount: number;
}

export interface RoleVisualSpec {
  role: MuscleRole;
  label: string;
  colorHex: string;
  emissiveHex: string;
  badgeBgClass: string;
  badgeTextClass: string;
  barClass: string;
  dotClass: string;
}
