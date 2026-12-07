import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../src/store/useAppStore';

describe('useAppStore superficial peel & selection behavior', () => {
  beforeEach(() => {
    useAppStore.setState({
      currentExerciseId: 'barbell_back_squat',
      patternGroup: 'all',
      filterMuscleId: null,
      hoveredMuscleId: null,
      selectedMuscleId: null,
      peelSuperficial: false,
      autoPeeledForDeep: false,
    });
  });

  it('auto-peels when focusing a deep muscle card and restores superficial rendering when clicking a superficial muscle card', () => {
    const store = useAppStore.getState();

    // Start non-peeled, click deep muscle card (adductors)
    store.selectMuscle('adductors', true);
    expect(useAppStore.getState().peelSuperficial).toBe(true);
    expect(useAppStore.getState().autoPeeledForDeep).toBe(true);
    expect(useAppStore.getState().selectedMuscleId).toBe('adductors');

    // Now click superficial muscle card (quadriceps) -> must turn off peel so it renders visibly
    useAppStore.getState().selectMuscle('quadriceps', true);
    expect(useAppStore.getState().peelSuperficial).toBe(false);
    expect(useAppStore.getState().autoPeeledForDeep).toBe(false);
    expect(useAppStore.getState().selectedMuscleId).toBe('quadriceps');
  });

  it('restores non-peeled state when deselecting after auto-peel, but preserves manual peel on deselect', () => {
    // Auto-peeled via deep card
    useAppStore.getState().selectMuscle('gluteus_medius', true);
    expect(useAppStore.getState().peelSuperficial).toBe(true);

    // Clicking empty space clears selection & restores non-peeled state
    useAppStore.getState().selectMuscle(null);
    expect(useAppStore.getState().peelSuperficial).toBe(false);

    // Manually enabling peel stays active even after deselecting a deep muscle
    useAppStore.getState().setPeelSuperficial(true);
    useAppStore.getState().selectMuscle('gluteus_medius', true);
    useAppStore.getState().selectMuscle(null);
    expect(useAppStore.getState().peelSuperficial).toBe(true);

    // Clicking a superficial muscle card still un-peels so the requested superficial muscle is visible
    useAppStore.getState().selectMuscle('quadriceps', true);
    expect(useAppStore.getState().peelSuperficial).toBe(false);
  });

  it('mirrors hand IK targets when mirrorMode is enabled and unlocks pinFeet when lifting a foot', () => {
    useAppStore.getState().setAppMode('free_pose');
    expect(useAppStore.getState().appMode).toBe('free_pose');
    expect(useAppStore.getState().isPlaying).toBe(false);

    useAppStore.getState().setMirrorMode(true);
    useAppStore.getState().updateIkTarget('leftHand', [0.32, 1.35, 0.25]);
    expect(useAppStore.getState().freePose.targets.rightHand).toEqual([-0.32, 1.35, 0.25]);

    useAppStore.getState().setPinFeet(true);
    useAppStore.getState().updateIkTarget('leftFoot', [0.15, 0.35, 0.2]);
    expect(useAppStore.getState().freePose.pinFeet).toBe(false);
    expect(useAppStore.getState().freePose.targets.rightFoot).toEqual([-0.15, 0.35, 0.2]);
  });
});
