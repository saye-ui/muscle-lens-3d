import { Anchor, CircleDot, FlipHorizontal2, Pause, Play, RotateCcw } from 'lucide-react';
import { getExerciseById, getPhaseAtProgress } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { PlaybackSpeed } from '../../types/anatomy';

const SPEED_OPTIONS: PlaybackSpeed[] = [0.35, 0.7, 1];

export function AnimationHud() {
  const appMode = useAppStore((s) => s.appMode);
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const speed = useAppStore((s) => s.speed);
  const phase = useAppStore((s) => s.phase);
  const mirrorMode = useAppStore((s) => s.freePose.mirrorMode);
  const pinFeet = useAppStore((s) => s.freePose.pinFeet);
  const showMidLimbHandles = useAppStore((s) => s.freePose.showMidLimbHandles);
  const activeDragHandle = useAppStore((s) => s.activeDragHandle);

  const togglePlaying = useAppStore((s) => s.togglePlaying);
  const setSpeed = useAppStore((s) => s.setSpeed);
  const setPhase = useAppStore((s) => s.setPhase);
  const setMirrorMode = useAppStore((s) => s.setMirrorMode);
  const setPinFeet = useAppStore((s) => s.setPinFeet);
  const setShowMidLimbHandles = useAppStore((s) => s.setShowMidLimbHandles);
  const resetFreePose = useAppStore((s) => s.resetFreePose);

  if (appMode === 'free_pose') {
    const dragLabelMap: Record<string, string> = {
      leftHand: '拖拽左手腕（IK 求解中）',
      rightHand: '拖拽右手腕（IK 求解中）',
      leftFoot: '拖拽左脚踝（IK 求解中）',
      rightFoot: '拖拽右脚踝（IK 求解中）',
      hips: '拖拽骨盆重心（联动下蹲/位移）',
      chest: '拖拽胸廓（调节躯干前倾与侧屈）',
      leftElbow: '拖拽左肘（调节手肘外展/内收平面）',
      rightElbow: '拖拽右肘（调节手肘外展/内收平面）',
      leftKnee: '拖拽左膝（调节膝关节外展/力线）',
      rightKnee: '拖拽右膝（调节膝关节外展/力线）',
      force_arrow: '拖拽 3D 阻力方向箭头（τ = r × F 实时推导中）',
    };

    return (
      <div className="absolute bottom-3 left-3 right-3 glass-hud rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-2xl flex items-center justify-between gap-2 flex-wrap z-10">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            id="toggle-mirror-btn"
            type="button"
            onClick={() => setMirrorMode(!mirrorMode)}
            aria-pressed={mirrorMode}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
              mirrorMode
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            <span>{mirrorMode ? '对称镜像：开' : '单侧独立'}</span>
          </button>

          <button
            id="toggle-pin-feet-btn"
            type="button"
            onClick={() => setPinFeet(!pinFeet)}
            aria-pressed={pinFeet}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
              pinFeet
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Anchor className="w-3.5 h-3.5" />
            <span>{pinFeet ? '双脚贴地：开' : '双脚自由'}</span>
          </button>

          <button
            id="toggle-mid-limb-handles-btn"
            type="button"
            onClick={() => setShowMidLimbHandles(!showMidLimbHandles)}
            aria-pressed={showMidLimbHandles}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
              showMidLimbHandles
                ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-slate-200'
            }`}
            title="显示或隐藏双肘/双膝中段方向调节球"
          >
            <CircleDot className="w-3.5 h-3.5" />
            <span>肘/膝控制球</span>
          </button>

          <button
            type="button"
            onClick={resetFreePose}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/80 border border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-600 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>
        </div>

        <div className="text-[11px] text-slate-300 flex items-center gap-2">
          {activeDragHandle ? (
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 font-medium">
              {dragLabelMap[activeDragHandle]}
            </span>
          ) : (
            <span className="text-slate-400 hidden xl:inline">
              蓝=手 · 绿=胸躯干 · 青/靛=肘膝 · 紫=脚 · 橙=骨盆 · 红箭头=外力
            </span>
          )}
        </div>
      </div>
    );
  }

  const exercise = getExerciseById(currentExerciseId);
  const currentPhase = getPhaseAtProgress(exercise, phase);
  const phasePercent = Math.round(phase * 100);

  const phaseBadgeClass =
    currentPhase.type === 'isometric'
      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35'
      : currentPhase.type === 'concentric'
        ? 'bg-red-500/15 text-red-300 border border-red-500/35'
        : 'bg-amber-500/15 text-amber-300 border border-amber-500/35';

  return (
    <div className="absolute bottom-3 left-3 right-3 glass-hud rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-2xl flex flex-col gap-2 z-10">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            id="play-pause-btn"
            type="button"
            onClick={togglePlaying}
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center transition shadow-sm"
            title={isPlaying ? '暂停播放' : '继续播放'}
            aria-label={isPlaying ? '暂停播放' : '继续播放'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-lg p-0.5 text-[11px] font-mono">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSpeed(opt)}
                className={`px-2 py-1 rounded-md transition ${
                  speed === opt
                    ? 'bg-slate-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt === 1 ? '1.0x' : `${opt}x`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400 hidden sm:inline">当前动作相位</span>
          <span
            id="hud-phase-badge"
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${phaseBadgeClass}`}
          >
            {currentPhase.label}
          </span>
        </div>

        <span className="text-[11px] text-slate-400 hidden md:inline">
          左键旋转 · 右键/Shift 上下平移 · 滚轮缩放 · 点击肌肉
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[11px] font-mono text-slate-400 w-9">起点</span>
        <input
          id="phase-slider"
          type="range"
          min={0}
          max={100}
          value={phasePercent}
          onChange={(e) => setPhase(Number(e.target.value) / 100, true)}
          aria-label="动作周期进度"
          className="studio-range flex-1"
        />
        <span
          id="phase-percent"
          className="text-[11px] font-mono text-slate-300 w-9 text-right tabular-nums"
        >
          {phasePercent}%
        </span>
      </div>
    </div>
  );
}
