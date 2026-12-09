import { useCallback, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { EyeOff, Bone, Layers, X, Loader2, AlertTriangle, Filter, MoveUpRight } from 'lucide-react';
import { getExerciseById, MUSCLE_BY_ID, ROLE_SPECS } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { CameraPreset } from '../../types/anatomy';
import { AnatomyScene } from './AnatomyScene';
import { AnimationHud } from './AnimationHud';
import { CameraRig } from './CameraRig';

const CAMERA_BUTTONS: { preset: CameraPreset; label: string }[] = [
  { preset: 'front', label: '正面' },
  { preset: 'back', label: '背面' },
  { preset: 'side', label: '侧面' },
  { preset: 'iso', label: '45° 默认' },
];

const INITIAL_CAMERA = {
  fov: 38,
  near: 0.1,
  far: 100,
  position: [2.15, 1.52, 3.45] as [number, number, number],
};

const GL_CONFIG = {
  antialias: true,
  powerPreference: 'high-performance' as const,
};

export function Viewport3D() {
  const [status, setStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: true,
    error: null,
  });

  const handleStatusChange = useCallback((next: { loading: boolean; error: string | null }) => {
    setStatus(next);
  }, []);

  const appMode = useAppStore((s) => s.appMode);
  const analysisViewMode = useAppStore((s) => s.analysisViewMode);
  const weightDisplayMode = useAppStore((s) => s.weightDisplayMode);
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const selectedMuscleId = useAppStore((s) => s.selectedMuscleId);
  const showSkeleton = useAppStore((s) => s.showSkeleton);
  const showLineOfPull = useAppStore((s) => s.showLineOfPull);
  const hideInactiveMuscles = useAppStore((s) => s.hideInactiveMuscles);
  const peelSuperficial = useAppStore((s) => s.peelSuperficial);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const liveActivations = useAppStore((s) => s.liveActivations);
  const liveStretches = useAppStore((s) => s.liveStretches);

  const setCameraPreset = useAppStore((s) => s.setCameraPreset);
  const setShowSkeleton = useAppStore((s) => s.setShowSkeleton);
  const setShowLineOfPull = useAppStore((s) => s.setShowLineOfPull);
  const setHideInactiveMuscles = useAppStore((s) => s.setHideInactiveMuscles);
  const setPeelSuperficial = useAppStore((s) => s.setPeelSuperficial);
  const selectMuscle = useAppStore((s) => s.selectMuscle);
  const setFilterMuscle = useAppStore((s) => s.setFilterMuscle);

  const handlePointerMissed = useCallback(() => {
    selectMuscle(null);
  }, [selectMuscle]);

  const exercise = getExerciseById(currentExerciseId);
  const selectedMuscle = selectedMuscleId ? MUSCLE_BY_ID[selectedMuscleId] : null;

  const useLiveActivation = appMode === 'free_pose' || weightDisplayMode === 'dynamic';
  const selectedActivation = selectedMuscleId
    ? useLiveActivation && liveActivations.length > 0
      ? liveActivations.find((m) => m.muscleId === selectedMuscleId)
      : exercise.muscles.find((m) => m.muscleId === selectedMuscleId)
    : null;
  const selectedStretch = selectedMuscleId
    ? liveStretches.find((s) => s.muscleId === selectedMuscleId)
    : null;

  return (
    <section
      aria-label="3D 人体骨骼肌肉视口"
      className="relative w-full h-[55vh] lg:h-full lg:w-[60%] studio-viewport-bg overflow-hidden shrink-0 select-none"
    >
      <div className="w-full h-full cursor-grab active:cursor-grabbing">
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={INITIAL_CAMERA}
          gl={GL_CONFIG}
          onPointerMissed={handlePointerMissed}
        >
          <AnatomyScene onStatusChange={handleStatusChange} />
          <CameraRig />
        </Canvas>
      </div>

      {/* Top Controls Overlay */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
        <div className="pointer-events-auto flex items-center gap-1 glass-hud rounded-xl p-1 shadow-lg text-xs">
          {CAMERA_BUTTONS.map(({ preset, label }) => {
            const active = cameraPreset === preset;
            return (
              <button
                key={preset}
                id={`cam-preset-${preset}`}
                type="button"
                onClick={() => setCameraPreset(preset)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all duration-150 ${
                  active
                    ? 'bg-slate-100 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto flex items-center gap-2 glass-hud rounded-xl px-3 py-1.5 shadow-lg text-xs">
          <button
            id="toggle-skeleton-btn"
            type="button"
            onClick={() => setShowSkeleton(!showSkeleton)}
            aria-pressed={showSkeleton}
            className={`flex items-center gap-1.5 font-medium transition ${
              showSkeleton ? 'text-slate-100' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Bone className="w-3.5 h-3.5" />
            <span>骨骼</span>
          </button>
          <span className="text-slate-700">|</span>
          <button
            id="toggle-line-of-pull-btn"
            type="button"
            onClick={() => setShowLineOfPull(!showLineOfPull)}
            aria-pressed={showLineOfPull}
            title="显示肌肉起止点 3D 肌力牵引线（止点向起点收缩拉动骨骼的方向）"
            className={`flex items-center gap-1.5 font-medium transition ${
              showLineOfPull ? 'text-amber-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            <MoveUpRight className="w-3.5 h-3.5" />
            <span>肌力线</span>
          </button>
          <span className="text-slate-700">|</span>
          <button
            id="toggle-peel-superficial-btn"
            type="button"
            onClick={() => setPeelSuperficial(!peelSuperficial)}
            aria-pressed={peelSuperficial}
            title="剥离表层大肌群为幽灵轮廓，清晰观察并点击深层肌群"
            className={`flex items-center gap-1.5 font-medium transition ${
              peelSuperficial ? 'text-sky-300' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>表层剥离</span>
          </button>
          <span className="text-slate-700">|</span>
          <button
            id="toggle-hide-inactive-btn"
            type="button"
            onClick={() => setHideInactiveMuscles(!hideInactiveMuscles)}
            aria-pressed={hideInactiveMuscles}
            className={`flex items-center gap-1.5 font-medium transition ${
              hideInactiveMuscles ? 'text-red-300' : 'text-slate-300 hover:text-white'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {analysisViewMode === 'stretch' ? '仅显著应变' : '隐藏未参与肌群'}
            </span>
            <span className="sm:hidden">仅高亮</span>
          </button>
        </div>
      </div>

      {/* View Legends (Stretch Legend / Line of Pull Legend / Peel Indicator) */}
      {!selectedMuscle && (
        <div className="absolute top-16 left-3 flex flex-col items-start gap-1.5 z-10 pointer-events-none">
          {analysisViewMode === 'stretch' && (
            <div className="glass-hud rounded-lg px-2.5 py-1 flex items-center gap-3 text-[11px] text-slate-200">
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-sky-400 inline-block" />
                <span>被拉伸 (&gt;+6%)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-orange-500 inline-block" />
                <span>处于缩短位 (&lt;-6%)</span>
              </span>
            </div>
          )}

          {showLineOfPull && (
            <div className="glass-hud rounded-lg px-2.5 py-1 flex items-center gap-2.5 text-[11px] text-slate-200">
              <span className="flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                <span>起点(固定)</span>
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-sky-400 inline-block" />
                <span>止点(牵拉端)</span>
              </span>
              <span className="text-amber-300/90 hidden sm:inline">▸ 箭头指向收缩拉动方向</span>
            </div>
          )}

          {peelSuperficial && analysisViewMode !== 'stretch' && (
            <div className="glass-hud rounded-lg px-2.5 py-1 flex items-center gap-1.5 text-[11px] text-sky-300">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>表层已剥离（可直接点选深层肌群）</span>
            </div>
          )}
        </div>
      )}

      {/* Loading / Error Indicator */}
      {status.loading && (
        <div className="absolute top-16 right-3 glass-hud rounded-lg px-3 py-1.5 flex items-center gap-2 text-xs text-slate-300 z-10">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-red-400" />
          <span>加载解剖模型与动作轨道...</span>
        </div>
      )}

      {status.error && (
        <div className="absolute top-16 right-3 bg-red-950/90 border border-red-500/40 rounded-lg px-3 py-2 flex items-center gap-2 text-xs text-red-200 z-10 max-w-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{status.error}</span>
        </div>
      )}

      {/* Floating Muscle Tooltip Card on 3D Mesh Click */}
      {selectedMuscle && (
        <div
          id="muscle-tooltip"
          className="absolute top-16 left-3 glass-hud rounded-xl px-3.5 py-3 shadow-2xl text-xs max-w-[265px] z-10"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-slate-100 truncate">
                  {selectedMuscle.name}
                </span>
                {selectedMuscle.layer === 'deep' && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[10px] font-semibold">
                    深层
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 truncate">{selectedMuscle.enName}</div>
            </div>
            <button
              type="button"
              onClick={() => selectMuscle(null)}
              className="p-0.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition"
              aria-label="关闭肌群简介"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-2">
            {analysisViewMode === 'stretch' && selectedStretch ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                  selectedStretch.status === 'stretched'
                    ? 'bg-sky-500/20 text-sky-300'
                    : selectedStretch.status === 'shortened'
                      ? 'bg-orange-500/20 text-orange-300'
                      : 'bg-slate-800 text-slate-400'
                }`}
              >
                <span>
                  {selectedStretch.status === 'stretched'
                    ? '被拉伸'
                    : selectedStretch.status === 'shortened'
                      ? '处于缩短位'
                      : '近中立位'}
                </span>
                <span className="font-mono">
                  {selectedStretch.strain >= 0 ? '+' : ''}
                  {Math.round(selectedStretch.strain * 100)}%
                </span>
              </span>
            ) : selectedActivation ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${ROLE_SPECS[selectedActivation.role].badgeBgClass} ${ROLE_SPECS[selectedActivation.role].badgeTextClass}`}
              >
                <span>{ROLE_SPECS[selectedActivation.role].label}</span>
                <span className="font-mono">{selectedActivation.weight}%</span>
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-800 text-slate-400">
                当前姿态未主导发力
              </span>
            )}
          </div>

          <p className="text-slate-300 mt-2 leading-relaxed">{selectedMuscle.description}</p>

          <button
            id="tooltip-filter-btn"
            type="button"
            onClick={() => setFilterMuscle(selectedMuscle.id)}
            className="mt-2.5 w-full flex items-center justify-center gap-1.5 bg-red-600 hover:bg-red-500 text-white py-1.5 rounded-lg text-[11px] font-semibold transition shadow-sm"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>查看练这块肌肉的动作</span>
          </button>
        </div>
      )}

      <AnimationHud />
    </section>
  );
}
