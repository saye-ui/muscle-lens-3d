import { Pause, Play } from 'lucide-react';
import { getExerciseById, getPhaseAtProgress } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { PlaybackSpeed } from '../../types/anatomy';

const SPEED_OPTIONS: PlaybackSpeed[] = [0.35, 0.7, 1];

export function AnimationHud() {
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const speed = useAppStore((s) => s.speed);
  const phase = useAppStore((s) => s.phase);

  const togglePlaying = useAppStore((s) => s.togglePlaying);
  const setSpeed = useAppStore((s) => s.setSpeed);
  const setPhase = useAppStore((s) => s.setPhase);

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
