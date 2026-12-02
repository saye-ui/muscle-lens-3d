import { describe, expect, it } from 'vitest';
import {
  EXERCISES,
  MUSCLES,
  MUSCLE_BY_ID,
  getPhaseAtProgress,
  getRoleSummary,
} from '../src/data/catalog';

describe('Anatomy & Exercise Data Integrity', () => {
  it('defines all 15 Phase 1 canonical muscle IDs with unique keys', () => {
    expect(MUSCLES).toHaveLength(15);
    const ids = MUSCLES.map((m) => m.id);
    expect(new Set(ids).size).toBe(15);

    for (const muscle of MUSCLES) {
      expect(muscle.id).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(muscle.name.trim().length).toBeGreaterThan(0);
      expect(muscle.enName.trim().length).toBeGreaterThan(0);
      expect(['front', 'back', 'side', 'iso']).toContain(muscle.defaultCamera);
    }
  });

  it('defines 8 preset exercises with valid muscle IDs and weights summing strictly to 100', () => {
    expect(EXERCISES).toHaveLength(8);
    const exerciseIds = new Set<string>();

    for (const exercise of EXERCISES) {
      expect(exerciseIds.has(exercise.id)).toBe(false);
      exerciseIds.add(exercise.id);

      expect(exercise.animationFile).toMatch(/^\/models\/animations\/[a-z_]+\.glb$/);

      const totalWeight = exercise.muscles.reduce((sum, m) => sum + m.weight, 0);
      expect(totalWeight).toBe(100);

      const summary = getRoleSummary(exercise);
      expect(summary.primary + summary.synergist + summary.stabilizer).toBe(100);

      for (const activation of exercise.muscles) {
        expect(MUSCLE_BY_ID[activation.muscleId]).toBeDefined();
        expect(activation.weight).toBeGreaterThan(0);
        for (const phase of exercise.phases) {
          expect(activation.phaseActions[phase.id]).toBeTruthy();
        }
      }
    }
  });

  it('covers [0.0, 1.0] continuously across every exercise phase definition', () => {
    for (const exercise of EXERCISES) {
      expect(exercise.phases.length).toBeGreaterThan(0);
      const first = exercise.phases[0];
      const last = exercise.phases[exercise.phases.length - 1];
      expect(first?.range[0]).toBe(0);
      expect(last?.range[1]).toBe(1);

      for (let i = 1; i < exercise.phases.length; i++) {
        const prev = exercise.phases[i - 1];
        const curr = exercise.phases[i];
        expect(curr?.range[0]).toBe(prev?.range[1]);
      }

      expect(getPhaseAtProgress(exercise, 0).id).toBe(first?.id);
      expect(getPhaseAtProgress(exercise, 1).id).toBe(last?.id);
    }
  });
});
