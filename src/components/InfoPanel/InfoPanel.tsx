import { Activity, Crosshair, Flame, Info, Layers, StretchHorizontal } from 'lucide-react';
import {
  getExerciseById,
  getPhaseAtProgress,
  getRoleSummary,
  MUSCLE_BY_ID,
  ROLE_SPECS,
} from '../../data/catalog';
import { useAppStore } from '../../store/useAppStore';
import type { MuscleRole, RoleSummary } from '../../types/anatomy';
import { FreePoseControls } from './FreePoseControls';

const ROLE_ORDER: MuscleRole[] = ['primary', 'synergist', 'stabilizer'];

interface DisplayMuscleRow {
  muscleId: string;
  role: MuscleRole;
  weight: number;
  actionDesc: string;
}

function summarizeRows(rows: DisplayMuscleRow[]): RoleSummary {
  const summary: RoleSummary = { primary: 0, synergist: 0, stabilizer: 0 };
  for (const r of rows) {
    summary[r.role] += r.weight;
  }
  return summary;
}

export function InfoPanel() {
  const appMode = useAppStore((s) => s.appMode);
  const analysisViewMode = useAppStore((s) => s.analysisViewMode);
  const weightDisplayMode = useAppStore((s) => s.weightDisplayMode);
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
  const bulgeIntensity = useAppStore((s) => s.bulgeIntensity);
  const liveActivations = useAppStore((s) => s.liveActivations);
  const liveStretches = useAppStore((s) => s.liveStretches);

  const setAnalysisViewMode = useAppStore((s) => s.setAnalysisViewMode);
  const setWeightDisplayMode = useAppStore((s) => s.setWeightDisplayMode);
  const setHoveredMuscle = useAppStore((s) => s.setHoveredMuscle);
  const selectMuscle = useAppStore((s) => s.selectMuscle);
  const setBoneOpacity = useAppStore((s) => s.setBoneOpacity);
  const setInactiveOpacity = useAppStore((s) => s.setInactiveOpacity);
  const setBulgeIntensity = useAppStore((s) => s.setBulgeIntensity);

  const exercise = getExerciseById(currentExerciseId);
  const currentPhase =
    exercise.phases.find((p) => p.id === activePhaseId) ?? exercise.phases[0]!;
  const boneOpacityPercent = Math.round(boneOpacity * 100);
  const opacityPercent = Math.round(inactiveOpacity * 100);
  const bulgePercent = Math.round(bulgeIntensity * 100);

  // Build active display rows based on mode (Preset Static vs Preset Dynamic vs Free Pose Torque)
  const useLiveRows =
    appMode === 'free_pose' || weightDisplayMode === 'dynamic';

  const displayRows: DisplayMuscleRow[] = useLiveRows
    ? liveActivations.map((a) => ({
        muscleId: a.muscleId,
        role: a.role,
        weight: a.weight,
        actionDesc: a.sideWeights
          ? `${a.actionLabel} · 左 ${a.sideWeights.l.toFixed(1)}% / 右 ${a.sideWeights.r.toFixed(1)}%`
          : a.actionLabel,
      }))
    : exercise.muscles.map((m) => ({
        muscleId: m.muscleId,
        role: m.role,
        weight: m.weight,
        actionDesc: m.phaseActions[currentPhase.id] ?? currentPhase.label,
      }));

  const roleSummary = useLiveRows ? summarizeRows(displayRows) : getRoleSummary(exercise);
  const hasDeepMuscles = displayRows.some((m) => MUSCLE_BY_ID[m.muscleId]?.layer === 'deep');

  // Stretch list sorted by strongest deformation first
  const sortedStretches = [...liveStretches]
    .filter((s) => s.status !== 'neutral')
    .sort((a, b) => Math.abs(b.strain) - Math.abs(a.strain));
  const stretchedCount = sortedStretches.filter((s) => s.status === 'stretched').length;
  const shortenedCount = sortedStretches.filter((s) => s.status === 'shortened').length;

  return (
    <aside
      aria-label="发力详情与生物力学信息面板"
      className="w-full h-[45vh] lg:h-full lg:w-[40%] glass-panel border-t lg:border-t-0 lg:border-l border-slate-800/80 flex flex-col min-h-0"
    >
      <div className="flex-1 overflow-y-auto custom-scroll p-4 sm:p-5 lg:p-6 space-y-5">
        {/* Unified Analysis View Switcher (Shared across Preset & Free Pose modes) */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div
            role="tablist"
            aria-label="视图分析维度"
            className="flex items-center bg-slate-900/95 border border-slate-700/80 rounded-xl p-1 text-xs"
          >
            <button
              id="view-activation-btn"
              type="button"
              role="tab"
              aria-selected={analysisViewMode === 'activation'}
              onClick={() => setAnalysisViewMode('activation')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition ${
                analysisViewMode === 'activation'
                  ? 'bg-red-500/20 text-red-200 border border-red-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>发力热力视图</span>
            </button>
            <button
              id="view-stretch-btn"
              type="button"
              role="tab"
              aria-selected={analysisViewMode === 'stretch'}
              onClick={() => setAnalysisViewMode('stretch')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition ${
                analysisViewMode === 'stretch'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <StretchHorizontal className="w-3.5 h-3.5" />
              <span>拉伸 / 缩短视图</span>
            </button>
          </div>

          {appMode === 'preset' && analysisViewMode === 'activation' && (
            <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-lg p-0.5 text-[11px]">
              <button
                id="weight-static-btn"
                type="button"
                onClick={() => setWeightDisplayMode('static')}
                className={`px-2 py-1 rounded-md font-medium transition ${
                  weightDisplayMode === 'static'
                    ? 'bg-slate-700 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                教学占比
              </button>
              <button
                id="weight-dynamic-btn"
                type="button"
                onClick={() => setWeightDisplayMode('dynamic')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md font-medium transition ${
                  weightDisplayMode === 'dynamic'
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="结合动作参考权重和当前姿态估算相对参与程度"
              >
                <Activity className="w-3 h-3" />
                <span>动态教学</span>
              </button>
            </div>
          )}
        </div>

        {/* Mode Header: Preset Exercise Overview OR Free Pose Controls */}
        {appMode === 'preset' ? (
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
        ) : (
          <FreePoseControls />
        )}

        {/* Main Analysis Section: Activation View vs Stretch View */}
        {analysisViewMode === 'activation' ? (
          <>
            {useLiveRows && (liveActivations.length === 0 || liveActivations[0]?.source === 'fallback') && (
              <p className="text-xs text-amber-200">{liveActivations.length ? '当前姿态缺少有效力矩，仅显示动作教学参考。' : '当前没有可用的肌群评分。'}</p>
            )}
            {/* Role Stacked Bar */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2 gap-2 flex-wrap">
                <span className="font-semibold text-slate-200">
                  {appMode === 'free_pose'
                    ? '姿态教学权重'
                    : weightDisplayMode === 'dynamic'
                      ? liveActivations[0]?.source === 'fallback' ? '动作教学参考' : '动态教学权重'
                      : '参与肌群发力结构'}
                </span>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  {ROLE_ORDER.map((role) => (
                    <span key={role} className="flex items-center gap-1.5">
                      <i
                        className={`w-2 h-2 rounded-full inline-block ${ROLE_SPECS[role].dotClass}`}
                      />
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
                      className={`${ROLE_SPECS[role].barClass} h-full transition-all duration-150`}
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
                  {displayRows.length} 组肌群
                </span>
              </div>

              <div id="muscle-list" className="space-y-2.5">
                {displayRows.map((row) => {
                  const muscle = MUSCLE_BY_ID[row.muscleId];
                  if (!muscle) return null;

                  const roleSpec = ROLE_SPECS[row.role];
                  const isSelected = selectedMuscleId === row.muscleId;
                  const isHovered = hoveredMuscleId === row.muscleId;
                  const isDeep = muscle.layer === 'deep';

                  return (
                    <button
                      key={row.muscleId}
                      type="button"
                      data-muscle={row.muscleId}
                      onMouseEnter={() => setHoveredMuscle(row.muscleId)}
                      onMouseLeave={() => {
                        if (useAppStore.getState().hoveredMuscleId === row.muscleId) {
                          setHoveredMuscle(null);
                        }
                      }}
                      onClick={() => selectMuscle(row.muscleId, true)}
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
                            {row.weight}%
                          </span>
                        </div>
                      </div>

                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-2">
                        <div
                          style={{ width: `${row.weight}%` }}
                          className={`${roleSpec.barClass} h-full rounded-full transition-all duration-150`}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 shrink-0">
                          {appMode === 'free_pose' ? '力矩发力机制' : '当前运动类型'}
                        </span>
                        <span className="font-medium text-slate-200 truncate">{row.actionDesc}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          /* Stretch / Shortening Real-Time Geometric Analysis Section */
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
              <span className="font-semibold text-slate-200">实时几何拉伸 / 缩短监测</span>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <i className="w-2 h-2 rounded-full bg-sky-400 inline-block" />
                  <span>被拉伸 {stretchedCount} 组</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="w-2 h-2 rounded-full bg-orange-500 inline-block" />
                  <span>缩短位 {shortenedCount} 组</span>
                </span>
              </div>
            </div>

            {sortedStretches.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/55 p-4 text-xs text-slate-400 text-center">
                当前姿态接近自然中立站姿，各肌群起止点长度变化在 ±6% 以内。请播放动作或拖拽四肢/躯干观察拉伸变化。
              </div>
            ) : (
              <div id="stretch-muscle-list" className="space-y-2">
                {sortedStretches.map((item) => {
                  const muscle = MUSCLE_BY_ID[item.muscleId];
                  if (!muscle) return null;

                  const isStretched = item.status === 'stretched';
                  const pct = Math.round(item.strain * 100);
                  const barWidth = Math.min(100, Math.round((Math.abs(item.strain) / 0.35) * 100));
                  const isSelected = selectedMuscleId === item.muscleId;
                  const isHovered = hoveredMuscleId === item.muscleId;
                  const isDeep = muscle.layer === 'deep';

                  return (
                    <button
                      key={`${item.muscleId}_${item.side}`}
                      type="button"
                      onMouseEnter={() => setHoveredMuscle(item.muscleId)}
                      onMouseLeave={() => {
                        if (useAppStore.getState().hoveredMuscleId === item.muscleId) {
                          setHoveredMuscle(null);
                        }
                      }}
                      onClick={() => selectMuscle(item.muscleId, true)}
                      className={`w-full text-left rounded-xl border p-3 transition-all duration-150 ${
                        isSelected
                          ? 'border-sky-400/60 bg-slate-800/90'
                          : isHovered
                            ? 'border-slate-600 bg-slate-800/75'
                            : 'border-slate-800/90 bg-slate-900/55 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-sm text-slate-100 truncate">
                            {item.side === 'l' ? '左' : '右'} · {muscle.name}
                          </span>
                          {isDeep && (
                            <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/25 text-sky-300 text-[10px] font-medium">
                              <Layers className="w-2.5 h-2.5" />
                              <span>深层</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              isStretched
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-orange-500/20 text-orange-300'
                            }`}
                          >
                            {isStretched ? '被拉伸' : '缩短位'}
                          </span>
                          <span
                            className={`font-mono font-bold text-sm w-12 text-right tabular-nums ${
                              isStretched ? 'text-sky-300' : 'text-orange-300'
                            }`}
                          >
                            {pct >= 0 ? `+${pct}%` : `${pct}%`}
                          </span>
                        </div>
                      </div>

                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${barWidth}%` }}
                          className={`h-full rounded-full transition-all duration-150 ${
                            isStretched ? 'bg-sky-400' : 'bg-orange-500'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Opacity & Muscle Bulge Sliders & Scientific Disclaimer */}
        <div className="pt-3.5 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <label
              htmlFor="muscle-bulge-slider"
              className="font-medium text-slate-300"
              title="调节局部形变，设为 0% 可关闭肌腹附加位移"
            >
              肌腹收缩形变
            </label>
            <input
              id="muscle-bulge-slider"
              type="range"
              min={0}
              max={180}
              step={10}
              value={bulgePercent}
              onChange={(e) => setBulgeIntensity(Number(e.target.value) / 100)}
              className="studio-range w-32"
            />
            <span className="font-mono text-slate-300 w-9 text-right tabular-nums">
              {bulgePercent === 0 ? '关闭' : `${bulgePercent}%`}
            </span>
          </div>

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
              {analysisViewMode === 'stretch'
                ? '左右肌肉分别计算，百分比表示肌肉路径长度相对中立站姿的变化。'
                : appMode === 'free_pose' || weightDisplayMode === 'dynamic'
                  ? '百分比表示相对教学权重。自由摆姿采用受力与姿态规则，预设动作还结合动作表和播放阶段。数值不代表实测肌电或肌肉张力。'
                  : '当前显示动作教学参考权重，选择「动态教学」可查看随姿态变化的估算。'}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
