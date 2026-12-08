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

  it('mirrors fine joint angles and IK drags when mirrorMode is on, and allows unilateral editing when off', () => {
    useAppStore.getState().setAppMode('free_pose');
    expect(useAppStore.getState().appMode).toBe('free_pose');
    expect(useAppStore.getState().isPlaying).toBe(false);

    useAppStore.getState().setMirrorMode(true);
    useAppStore.getState().setJointAngle('leftElbowFlexDeg', 85);
    expect(useAppStore.getState().freePose.jointPose.rightElbowFlexDeg).toBe(85);

    useAppStore.getState().nudgeJointAngle('leftElbowFlexDeg', 5);
    expect(useAppStore.getState().freePose.jointPose.leftElbowFlexDeg).toBe(90);
    expect(useAppStore.getState().freePose.jointPose.rightElbowFlexDeg).toBe(90);

    // Disable mirror -> adjust only right elbow independently
    useAppStore.getState().setMirrorMode(false);
    useAppStore.getState().setJointAngle('rightElbowFlexDeg', 20);
    expect(useAppStore.getState().freePose.jointPose.leftElbowFlexDeg).toBe(90);
    expect(useAppStore.getState().freePose.jointPose.rightElbowFlexDeg).toBe(20);

    // Body posture preset switching (supine / prone / seated)
    useAppStore.getState().applyBodyPosturePreset('supine');
    expect(useAppStore.getState().freePose.jointPose.rootPitchDeg).toBe(-90);
    expect(useAppStore.getState().freePose.pinFeet).toBe(false);

    useAppStore.getState().applyBodyPosturePreset('prone');
    expect(useAppStore.getState().freePose.jointPose.rootPitchDeg).toBeGreaterThan(70);

    useAppStore.getState().applyBodyPosturePreset('seated');
    expect(useAppStore.getState().freePose.jointPose.leftHipFlexDeg).toBeGreaterThan(80);
    expect(useAppStore.getState().freePose.jointPose.leftKneeFlexDeg).toBeGreaterThan(80);
  });
});
