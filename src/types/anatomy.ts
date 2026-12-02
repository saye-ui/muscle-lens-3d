export type MuscleRole = 'primary' | 'synergist' | 'stabilizer';

export type MuscleLayer = 'superficial' | 'deep';

export type ContractionType = 'concentric' | 'eccentric' | 'isometric';

export type CameraPreset = 'front' | 'back' | 'side' | 'iso';

export type MuscleCategory = 'chest' | 'shoulders' | 'arms' | 'back' | 'core' | 'legs';

export type PatternGroup = 'all' | 'push' | 'pull' | 'lower' | 'core_isolation';

export type PlaybackSpeed = 0.35 | 0.7 | 1;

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
