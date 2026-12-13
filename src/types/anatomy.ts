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

export type BodyPosturePreset =
  | 'standing'
  | 'seated'
  | 'squat'
  | 'supine'
  | 'prone'
  | 'side_lying';

export type IkHandleId =
  | 'leftHand'
  | 'rightHand'
  | 'leftFoot'
  | 'rightFoot'
  | 'hips'
  | 'chest'
  | 'leftElbow'
  | 'rightElbow'
  | 'leftKnee'
  | 'rightKnee';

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

export type Side = 'l' | 'r';

export interface LiveMuscleStretch {
  side: Side;
  muscleId: string;
  strain: number;
  status: MuscleStretchStatus;
  currentLength: number;
  restLength: number;
}

export interface LiveMuscleActivation {
  source: 'rules' | 'preset' | 'fallback';
  sideWeights?: Record<Side, number>;
  muscleId: string;
  role: MuscleRole;
  weight: number;
  rawScore: number;
  actionLabel: string;
}

/**
 * Complete unified 14-bone joint angle representation (degrees) + whole-body root posture.
 * Supports standing, seated, deep squat, supine (lying on back), prone (lying face-down),
 * and side-lying postures with seamless IK drag writeback and exact FK fine sliders.
 */
export interface JointPoseAngles {
  // Whole-body root orientation & floor offset (enables prone/supine/side-lying/seated)
  rootPos: Vec3Tuple;
  rootPitchDeg: number; // +90 = prone (趴下), -90 = supine (仰躺)
  rootYawDeg: number;
  rootRollDeg: number; // ±90 = side-lying (侧卧)

  // Pelvis position (local to RigRoot) & orientation
  hipsPos: Vec3Tuple;
  hipsPitchDeg: number; // + = forward hip hinge
  hipsYawDeg: number;
  hipsRollDeg: number;

  // Spine (lumbar/thoracic)
  spinePitchDeg: number;
  spineYawDeg: number;
  spineRollDeg: number;

  // Neck / Head
  neckPitchDeg: number;
  neckYawDeg: number;
  neckRollDeg: number;

  // Left & Right Upper Limb (Arm X=flex/ext, Y=int/ext rot, Z=abd/add; ForeArm X=elbow flex)
  leftArmPitchDeg: number;
  leftArmYawDeg: number;
  leftArmAbdDeg: number; // canonical abduction (+ = outward/upward for BOTH sides!)
  leftElbowFlexDeg: number; // canonical flexion 0..140 (+ = bent!)

  rightArmPitchDeg: number;
  rightArmYawDeg: number;
  rightArmAbdDeg: number;
  rightElbowFlexDeg: number;

  // Left & Right Lower Limb (UpLeg X=flex/ext, Y=rot, Z=abd; Leg X=knee flex; Foot X=ankle)
  leftHipFlexDeg: number; // canonical hip flexion (-35 ext .. +125 flex)
  leftHipYawDeg: number;
  leftHipAbdDeg: number; // canonical hip abduction (-18 add .. +50 abd)
  leftKneeFlexDeg: number; // canonical knee flexion 0..138 (+ = bent!)
  leftAnkleDeg: number; // -38 dorsiflex .. +55 plantarflex

  rightHipFlexDeg: number;
  rightHipYawDeg: number;
  rightHipAbdDeg: number;
  rightKneeFlexDeg: number;
  rightAnkleDeg: number;
}

export type JointAngleKey = Exclude<keyof JointPoseAngles, 'rootPos' | 'hipsPos'>;

export interface FreePoseConfig {
  externalForceN: number;
  jointPose: JointPoseAngles;
  mirrorMode: boolean;
  pinFeet: boolean;
  showMidLimbHandles: boolean;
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
