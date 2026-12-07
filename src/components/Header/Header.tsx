import { ChevronDown, Download, Move3d, PlayCircle, RotateCcw, X } from 'lucide-react';
import {
  filterExercises,
  MUSCLE_BY_ID,
  PATTERN_GROUP_OPTIONS,
} from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { PatternGroup } from '../../types/anatomy';

export function Header() {
  const appMode = useAppStore((s) => s.appMode);
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const patternGroup = useAppStore((s) => s.patternGroup);
  const filterMuscleId = useAppStore((s) => s.filterMuscleId);

  const setAppMode = useAppStore((s) => s.setAppMode);
  const selectExercise = useAppStore((s) => s.selectExercise);
  const setPatternGroup = useAppStore((s) => s.setPatternGroup);
  const setFilterMuscle = useAppStore((s) => s.setFilterMuscle);
  const requestImportCurrentExercisePose = useAppStore((s) => s.requestImportCurrentExercisePose);
  const resetFreePose = useAppStore((s) => s.resetFreePose);

  const visibleExercises = filterExercises(patternGroup, filterMuscleId);
  const filteredMuscle = filterMuscleId ? MUSCLE_BY_ID[filterMuscleId] : null;

  return (
    <header className="h-14 shrink-0 bg-[#090f1d]/95 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-5 flex items-center justify-between gap-2.5 sm:gap-3 z-20">
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500 to-red-700 flex items-center justify-center text-white font-bold text-xs tracking-wider shadow-[0_0_16px_rgba(239,68,68,0.35)]">
          3D
        </div>
        <div className="leading-tight hidden lg:block">
          <h1 className="text-sm font-bold tracking-tight text-slate-100">MuscleLens 3D</h1>
          <p className="text-[11px] text-slate-400">健身肌群发力可视化工作室</p>
        </div>

        {/* Preset vs Free Pose Mode Switcher */}
        <div
          role="tablist"
          aria-label="应用模式切换"
          className="flex items-center bg-slate-900/95 border border-slate-700/80 rounded-lg p-0.5 text-xs shrink-0"
        >
          <button
            id="mode-preset-btn"
            type="button"
            role="tab"
            aria-selected={appMode === 'preset'}
            onClick={() => setAppMode('preset')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition ${
              appMode === 'preset'
                ? 'bg-slate-100 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <PlayCircle className="w-3.5 h-3.5" />
            <span>预置动作</span>
          </button>
          <button
            id="mode-free-pose-btn"
            type="button"
            role="tab"
            aria-selected={appMode === 'free_pose'}
            onClick={() => setAppMode('free_pose')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition ${
              appMode === 'free_pose'
                ? 'bg-sky-400 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Move3d className="w-3.5 h-3.5" />
            <span>自由摆姿</span>
          </button>
        </div>
      </div>

      {appMode === 'preset' ? (
        <>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {/* Compact Pattern Group Filter */}
            <div className="relative shrink-0">
              <select
                id="pattern-group-select"
                aria-label="按动作模式筛选"
                value={patternGroup}
                onChange={(e) => setPatternGroup(e.target.value as PatternGroup)}
                className="appearance-none bg-slate-900/95 border border-slate-700/80 hover:border-slate-600 text-slate-200 text-xs font-medium rounded-lg pl-2.5 pr-7 py-1.5 cursor-pointer focus:outline-none focus:border-slate-500 transition"
              >
                {PATTERN_GROUP_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-slate-900 text-slate-100">
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>

            {/* Horizontally Scrollable Exercise Quick Bar */}
            <nav
              aria-label="预置动作切换"
              className="flex items-center gap-1.5 overflow-x-auto py-1 no-scrollbar min-w-0 flex-1"
            >
              {visibleExercises.length === 0 ? (
                <span className="text-xs text-slate-500 px-2">当前筛选条件下暂无动作</span>
              ) : (
                visibleExercises.map((exercise) => {
                  const isActive = exercise.id === currentExerciseId;
                  return (
                    <button
                      key={exercise.id}
                      id={`exercise-tab-${exercise.id}`}
                      type="button"
                      onClick={() => selectExercise(exercise.id)}
                      className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 ${
                        isActive
                          ? 'bg-slate-100 text-slate-950 shadow-sm'
                          : 'bg-slate-800/70 text-slate-300 hover:bg-slate-700/80 hover:text-white'
                      }`}
                    >
                      {exercise.name}
                    </button>
                  );
                })
              )}
            </nav>
          </div>

          {filteredMuscle ? (
            <div
              id="filter-banner"
              className="shrink-0 flex items-center gap-1.5 bg-red-500/15 border border-red-500/35 text-red-200 px-2.5 py-1 rounded-full text-xs font-medium"
            >
              <span className="truncate max-w-[140px]">
                练「{filteredMuscle.name}」({visibleExercises.length})
              </span>
              <button
                id="clear-filter-btn"
                type="button"
                onClick={() => setFilterMuscle(null)}
                className="p-0.5 rounded-full hover:bg-red-500/30 text-red-200 transition"
                title="清除肌群筛选"
                aria-label="清除肌群筛选"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
              <span>25 组标准肌群 · 12 动作</span>
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 min-w-0 flex-1">
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-300 truncate">
            <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
            <span className="truncate">
              直接拖拽 3D 手脚/骨盆球体摆姿，拖拽红色箭头球头调整外部阻力方向（已启用 ROM 限位防扭曲）
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              id="header-import-pose-btn"
              type="button"
              onClick={requestImportCurrentExercisePose}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800/85 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition"
              title="抓取当前预置动作定格姿态作为起点"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">导入动作定格</span>
            </button>
            <button
              id="header-reset-pose-btn"
              type="button"
              onClick={resetFreePose}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800/85 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition"
              title="重置为自然立正站姿"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              <span>重置立正</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
