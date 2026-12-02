import { X } from 'lucide-react';
import { EXERCISES, getExercisesByMuscle, MUSCLE_BY_ID } from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';

export function Header() {
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const filterMuscleId = useAppStore((s) => s.filterMuscleId);
  const selectExercise = useAppStore((s) => s.selectExercise);
  const setFilterMuscle = useAppStore((s) => s.setFilterMuscle);

  const visibleExercises = filterMuscleId ? getExercisesByMuscle(filterMuscleId) : EXERCISES;
  const filteredMuscle = filterMuscleId ? MUSCLE_BY_ID[filterMuscleId] : null;

  return (
    <header className="h-14 shrink-0 bg-[#090f1d]/95 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-5 flex items-center justify-between gap-3 z-20">
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500 to-red-700 flex items-center justify-center text-white font-bold text-xs tracking-wider shadow-[0_0_16px_rgba(239,68,68,0.35)]">
          3D
        </div>
        <div className="leading-tight">
          <h1 className="text-sm font-bold tracking-tight text-slate-100">MuscleLens 3D</h1>
          <p className="text-[11px] text-slate-400 hidden sm:block">健身肌群发力可视化工作室</p>
        </div>
      </div>

      <nav
        aria-label="预置动作切换"
        className="flex items-center gap-1.5 overflow-x-auto py-1 no-scrollbar min-w-0"
      >
        {visibleExercises.map((exercise) => {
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
        })}
      </nav>

      {filteredMuscle ? (
        <div
          id="filter-banner"
          className="shrink-0 flex items-center gap-1.5 bg-red-500/15 border border-red-500/35 text-red-200 px-2.5 py-1 rounded-full text-xs font-medium"
        >
          <span className="truncate max-w-[150px]">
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
          <span>15 组标准肌群</span>
        </div>
      )}
    </header>
  );
}
