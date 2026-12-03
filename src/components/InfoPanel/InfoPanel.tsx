import { Crosshair, Info, Layers } from 'lucide-react';
import {
  getExerciseById,
  getPhaseAtProgress,
  getRoleSummary,
  MUSCLE_BY_ID,
  ROLE_SPECS,
} from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { MuscleRole } from '../../types/anatomy';

const ROLE_ORDER: MuscleRole[] = ['primary', 'synergist', 'stabilizer'];

export function InfoPanel() {
  const currentExerciseId = useAppStore((s) => s.currentExerciseId);
  const activePhaseId = useAppStore(
    (s) => getPhaseAtProgress(getExerciseById(s.currentExerciseId), s.phase).id,
  );
  const hoveredMuscleId = useAppStore((s) => s.hoveredMuscleId);
  const selectedMuscleId = useAppStore((s) => s.selectedMuscleId);
  const showSkeleton = useAppStore((s) => s.showSkeleton);
  const boneOpacity = useAppStore((s) => s.boneOpacity);
  const hideInactiveMuscles = useAppStore((s) => s.hideInactiveMuscles);
  const inactiveOpacity = useAppStore((s) => s.inactiveOpacity);

  const setHoveredMuscle = useAppStore((s) => s.setHoveredMuscle);
  const selectMuscle = useAppStore((s) => s.selectMuscle);
  const setBoneOpacity = useAppStore((s) => s.setBoneOpacity);
  const setInactiveOpacity = useAppStore((s) => s.setInactiveOpacity);

  const exercise = getExerciseById(currentExerciseId);
  const currentPhase =
    exercise.phases.find((p) => p.id === activePhaseId) ?? exercise.phases[0]!;
  const roleSummary = getRoleSummary(exercise);
  const boneOpacityPercent = Math.round(boneOpacity * 100);
  const opacityPercent = Math.round(inactiveOpacity * 100);
  const hasDeepMuscles = exercise.muscles.some(
    (m) => MUSCLE_BY_ID[m.muscleId]?.layer === 'deep',
  );

  return (
    <aside
      aria-label="发力详情与生物力学信息面板"
      className="w-full h-[45vh] lg:h-full lg:w-[40%] glass-panel border-t lg:border-t-0 lg:border-l border-slate-800/80 flex flex-col min-h-0"
    >
      <div className="flex-1 overflow-y-auto custom-scroll p-4 sm:p-5 lg:p-6 space-y-5">
        {/* Exercise Overview */}
        <div className="border-b border-slate-800/80 pb-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-semibold tracking-wide px-2.5 py-0.5 rounded-md bg-slate-800/90 text-slate-300 border border-slate-700/70">
              {exercise.patternLabel}
            </span>
            <span className="text-[11px] text-slate-400">器械：{exercise.equipment}</span>
          </div>

          <h2 className="text-xl font-bold tracking-tight text-slate-50">{exercise.name}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{exercise.enName}</p>

          <p className="text-xs text-slate-300 mt-3 leading-relaxed bg-slate-900/75 border border-slate-800/90 rounded-xl p-3">
            {exercise.cue}
          </p>
        </div>

        {/* Role Stacked Bar */}
        <div>
          <div className="flex items-center justify-between text-xs mb-2 gap-2 flex-wrap">
            <span className="font-semibold text-slate-200">参与肌群发力结构</span>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              {ROLE_ORDER.map((role) => (
                <span key={role} className="flex items-center gap-1.5">
                  <i className={`w-2 h-2 rounded-full inline-block ${ROLE_SPECS[role].dotClass}`} />
                  <span>
                    {ROLE_SPECS[role].label} {roleSummary[role]}%
                  </span>
                </span>
              ))}
            </div>
          </div>

          <div
            id="role-stacked-bar"
            className="w-full h-2.5 rounded-full overflow-hidden flex bg-slate-800/90"
          >
            {ROLE_ORDER.map((role) =>
              roleSummary[role] > 0 ? (
                <div
                  key={role}
                  style={{ width: `${roleSummary[role]}%` }}
                  className={`${ROLE_SPECS[role].barClass} h-full transition-all duration-300`}
                  title={`${ROLE_SPECS[role].label} ${roleSummary[role]}%`}
                />
              ) : null,
            )}
          </div>
        </div>

        {/* Participating Muscles List */}
        <div>
          <div className="flex items-center justify-between mb-2.5 gap-2">
            <h3 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-slate-400" />
              <span>
                参与肌群详情（悬停高亮 · 点击定位
                {hasDeepMuscles ? ' · 深层自动剥离表层' : ''}）
              </span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400 shrink-0">
              {exercise.muscles.length} 组肌群
            </span>
          </div>

          <div id="muscle-list" className="space-y-2.5">
            {exercise.muscles.map((activation) => {
              const muscle = MUSCLE_BY_ID[activation.muscleId];
              if (!muscle) return null;

              const roleSpec = ROLE_SPECS[activation.role];
              const isSelected = selectedMuscleId === activation.muscleId;
              const isHovered = hoveredMuscleId === activation.muscleId;
              const isDeep = muscle.layer === 'deep';
              const contractionDesc =
                activation.phaseActions[currentPhase.id] ?? currentPhase.label;

              return (
                <button
                  key={activation.muscleId}
                  type="button"
                  data-muscle={activation.muscleId}
                  onMouseEnter={() => setHoveredMuscle(activation.muscleId)}
                  onMouseLeave={() => {
                    if (useAppStore.getState().hoveredMuscleId === activation.muscleId) {
                      setHoveredMuscle(null);
                    }
                  }}
                  onClick={() => selectMuscle(activation.muscleId, true)}
                  className={`w-full text-left rounded-xl border p-3 transition-all duration-150 ${
                    isSelected
                      ? 'border-red-500/60 bg-slate-800/90 shadow-[0_0_20px_rgba(239,68,68,0.12)]'
                      : isHovered
                        ? 'border-slate-600 bg-slate-800/75'
                        : 'border-slate-800/90 bg-slate-900/55 hover:border-slate-700 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-sm text-slate-100 truncate">
                        {muscle.name}
                      </span>
                      {isDeep && (
                        <span
                          className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/25 text-sky-300 text-[10px] font-medium"
                          title="点击自动开启表层剥离以查看深层肌群"
                        >
                          <Layers className="w-2.5 h-2.5" />
                          <span>深层</span>
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500 truncate hidden sm:inline">
                        {muscle.enName}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${roleSpec.badgeBgClass} ${roleSpec.badgeTextClass}`}
                      >
                        {roleSpec.label}
                      </span>
                      <span className="font-mono font-bold text-sm text-slate-100 w-9 text-right tabular-nums">
                        {activation.weight}%
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-2">
                    <div
                      style={{ width: `${activation.weight}%` }}
                      className={`${roleSpec.barClass} h-full rounded-full transition-all duration-300`}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 shrink-0">当前运动类型</span>
                    <span className="font-medium text-slate-200 truncate">{contractionDesc}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Opacity Sliders & Disclaimer */}
        <div className="pt-3.5 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <label
              htmlFor="bone-opacity-slider"
              className={`font-medium ${!showSkeleton ? 'text-slate-500' : 'text-slate-300'}`}
            >
              骨骼透明度
            </label>
            <input
              id="bone-opacity-slider"
              type="range"
              min={10}
              max={100}
              value={boneOpacityPercent}
              disabled={!showSkeleton}
              onChange={(e) => setBoneOpacity(Number(e.target.value) / 100)}
              className="studio-range w-32 disabled:opacity-40"
            />
            <span className="font-mono text-slate-400 w-9 text-right tabular-nums">
              {!showSkeleton ? '隐藏' : `${boneOpacityPercent}%`}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 text-xs">
            <label
              htmlFor="inactive-opacity-slider"
              className={`font-medium ${hideInactiveMuscles ? 'text-slate-500' : 'text-slate-300'}`}
            >
              未参与肌群透明度
            </label>
            <input
              id="inactive-opacity-slider"
              type="range"
              min={0}
              max={45}
              value={opacityPercent}
              disabled={hideInactiveMuscles}
              onChange={(e) => setInactiveOpacity(Number(e.target.value) / 100)}
              className="studio-range w-32 disabled:opacity-40"
            />
            <span className="font-mono text-slate-400 w-9 text-right tabular-nums">
              {hideInactiveMuscles ? '隐藏' : `${opacityPercent}%`}
            </span>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
            <p>
              参与比例为标准动作教学参考权重（总计 100%），实际肌电激活度随负重、站距/握距及个人解剖比例浮动。
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
