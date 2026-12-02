import musclesRaw from './muscles.json';
import exercisesRaw from './exercises.json';
import type {
  ExerciseDefinition,
  ExercisePhase,
  MuscleDefinition,
  MuscleRole,
  PatternGroup,
  RoleSummary,
  RoleVisualSpec,
} from '../types/anatomy';

export const MUSCLES: readonly MuscleDefinition[] = musclesRaw as MuscleDefinition[];

export const MUSCLE_BY_ID: Readonly<Record<string, MuscleDefinition>> = Object.freeze(
  Object.fromEntries(MUSCLES.map((muscle) => [muscle.id, muscle])),
);

export const EXERCISES: readonly ExerciseDefinition[] = exercisesRaw as unknown as ExerciseDefinition[];

export const EXERCISE_BY_ID: Readonly<Record<string, ExerciseDefinition>> = Object.freeze(
  Object.fromEntries(EXERCISES.map((exercise) => [exercise.id, exercise])),
);

export const PATTERN_GROUP_OPTIONS: ReadonlyArray<{ id: PatternGroup; label: string }> = Object.freeze([
  { id: 'all', label: '全部模式' },
  { id: 'push', label: '推类动作' },
  { id: 'pull', label: '拉类动作' },
  { id: 'lower', label: '下肢动作' },
  { id: 'core_isolation', label: '核心与孤立' },
]);

export const ROLE_SPECS: Readonly<Record<MuscleRole, RoleVisualSpec>> = Object.freeze({
  primary: {
    role: 'primary',
    label: '主动肌',
    colorHex: '#EF4444',
    emissiveHex: '#991B1B',
    badgeBgClass: 'bg-red-500/15 border border-red-500/30',
    badgeTextClass: 'text-red-300',
    barClass: 'bg-red-500',
    dotClass: 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]',
  },
  synergist: {
    role: 'synergist',
    label: '协同肌',
    colorHex: '#F59E0B',
    emissiveHex: '#92400E',
    badgeBgClass: 'bg-amber-500/15 border border-amber-500/30',
    badgeTextClass: 'text-amber-300',
    barClass: 'bg-amber-500',
    dotClass: 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.75)]',
  },
  stabilizer: {
    role: 'stabilizer',
    label: '稳定肌',
    colorHex: '#06B6D4',
    emissiveHex: '#155E75',
    badgeBgClass: 'bg-cyan-500/15 border border-cyan-500/30',
    badgeTextClass: 'text-cyan-300',
    barClass: 'bg-cyan-500',
    dotClass: 'bg-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.75)]',
  },
});

export function getExerciseById(id: string): ExerciseDefinition {
  const found = EXERCISE_BY_ID[id];
  if (found) return found;
  const fallback = EXERCISES[0];
  if (!fallback) {
    throw new Error('EXERCISES catalog cannot be empty');
  }
  return fallback;
}

export function getPhaseAtProgress(exercise: ExerciseDefinition, progress: number): ExercisePhase {
  const clamped = Math.max(0, Math.min(1, progress));
  for (let i = 0; i < exercise.phases.length; i++) {
    const phase = exercise.phases[i];
    if (!phase) continue;
    const [start, end] = phase.range;
    const isLast = i === exercise.phases.length - 1;
    if (clamped >= start && (clamped < end || (isLast && clamped <= end))) {
      return phase;
    }
  }
  const fallback = exercise.phases[0];
  if (!fallback) {
    throw new Error(`Exercise "${exercise.id}" has no phases configured`);
  }
  return fallback;
}

export function getRoleSummary(exercise: ExerciseDefinition): RoleSummary {
  const summary: RoleSummary = { primary: 0, synergist: 0, stabilizer: 0 };
  for (const muscle of exercise.muscles) {
    summary[muscle.role] += muscle.weight;
  }
  return summary;
}

export function getExercisesByMuscle(muscleId: string): ExerciseDefinition[] {
  return EXERCISES.filter((exercise) =>
    exercise.muscles.some((activation) => activation.muscleId === muscleId),
  );
}

export function filterExercises(
  patternGroup: PatternGroup,
  filterMuscleId: string | null,
): ExerciseDefinition[] {
  return EXERCISES.filter((exercise) => {
    const matchesPattern = patternGroup === 'all' || exercise.patternGroup === patternGroup;
    const matchesMuscle =
      !filterMuscleId || exercise.muscles.some((m) => m.muscleId === filterMuscleId);
    return matchesPattern && matchesMuscle;
  });
}
