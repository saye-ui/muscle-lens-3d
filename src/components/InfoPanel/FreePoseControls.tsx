import { MUSCLE_BY_ID } from '../../data/catalog';
import { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Compass,
  Minus,
  Plus,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  createBodyPosturePreset,
  createNeutralJointPose,
  JOINT_DEG_LIMITS,
} from '../../engine/ikController';
import { useAppStore } from '../../store/useAppStore';
import type {
  BodyPosturePreset,
  JointAngleKey,
  LoadPointId,
  Vec3Tuple,
} from '../../types/anatomy';

type FineTabId = 'posture' | 'torso' | 'arms' | 'legs';

const BODY_POSTURE_BUTTONS: Array<{ id: BodyPosturePreset; label: string }> = [
  { id: 'standing', label: '站姿' },
  { id: 'seated', label: '蹲坐' },
  { id: 'squat', label: '全深蹲' },
  { id: 'supine', label: '仰躺' },
  { id: 'prone', label: '趴下' },
  { id: 'side_lying', label: '侧卧' },
];

const LOAD_POINT_OPTIONS: Array<{ id: LoadPointId; label: string }> = [
  { id: 'both_hands', label: '双手对称' },
  { id: 'left_hand', label: '左手单侧' },
  { id: 'right_hand', label: '右手单侧' },
  { id: 'shoulders', label: '肩部扛铃' },
  { id: 'pelvis', label: '骨盆负重' },
];

const FORCE_DIR_PRESETS: Array<{
  id: string;
  label: string;
  sublabel: string;
  dir: Vec3Tuple;
  icon: 'down' | 'up' | 'back' | 'front';
}> = [
  { id: 'down', label: '重力向下', sublabel: '哑铃/杠铃', dir: [0, -1, 0], icon: 'down' },
  { id: 'up', label: '向上拉力', sublabel: '下拉/下压', dir: [0, 1, 0], icon: 'up' },
  { id: 'back', label: '向后推阻', sublabel: '前推/推胸', dir: [0, 0, -1], icon: 'back' },
  { id: 'front', label: '向前拉阻', sublabel: '坐姿划船', dir: [0, 0, 1], icon: 'front' },
];

function isSameDirection(a: Vec3Tuple, b: Vec3Tuple): boolean {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return dot > 0.94;
}

interface AngleSliderRowProps {
  label: string;
  angleKey: JointAngleKey;
  value: number;
  onChange: (key: JointAngleKey, deg: number) => void;
  onNudge: (key: JointAngleKey, delta: number) => void;
}

function AngleSliderRow({ label, angleKey, value, onChange, onNudge }: AngleSliderRowProps) {
  const [min, max] = JOINT_DEG_LIMITS[angleKey];
  const rounded = Math.round(value);

  return (
    <div className="flex items-center gap-1.5 text-[11px]">
      <span className="text-slate-400 w-20 shrink-0 truncate" title={label}>
        {label}
      </span>
      <button
        type="button"
        onClick={() => onNudge(angleKey, -1)}
        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0 transition"
        title="减 1°"
        aria-label={`${label} 减 1 度`}
      >
        <Minus className="w-2.5 h-2.5" />
      </button>
      <input
        id={`slider-${angleKey}`}
        type="range"
        min={min}
        max={max}
        step={1}
        value={rounded}
        onChange={(e) => onChange(angleKey, Number(e.target.value))}
        className="studio-range flex-1 min-w-[70px]"
      />
      <button
        type="button"
        onClick={() => onNudge(angleKey, 1)}
        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0 transition"
        title="加 1°"
        aria-label={`${label} 加 1 度`}
      >
        <Plus className="w-2.5 h-2.5" />
      </button>
      <button
        type="button"
        onClick={() => onChange(angleKey, 0)}
        title="点击快速归零 (0°)"
        className="font-mono text-slate-200 hover:text-sky-300 w-10 text-right tabular-nums shrink-0 transition"
      >
        {rounded}°
      </button>
    </div>
  );
}

export function FreePoseControls() {
  const [fineOpen, setFineOpen] = useState(true);
  const [fineTab, setFineTab] = useState<FineTabId>('arms');
  const [editSide, setEditSide] = useState<'left' | 'right'>('left');

  const freePose = useAppStore((s) => s.freePose);
  const analysisViewMode = useAppStore((s) => s.analysisViewMode);

  const setLoadPoint = useAppStore((s) => s.setLoadPoint);
  const elbows = useAppStore(s=>s.elbows);
  const setExternalForce = useAppStore(s=>s.setExternalForce);
  const setForceDirection = useAppStore((s) => s.setForceDirection);
  const setJointAngle = useAppStore((s) => s.setJointAngle);
  const nudgeJointAngle = useAppStore((s) => s.nudgeJointAngle);
  const setHipsHeight = useAppStore((s) => s.setHipsHeight);
  const setRootHeight = useAppStore((s) => s.setRootHeight);
  const applyBodyPosturePreset = useAppStore((s) => s.applyBodyPosturePreset);
  const autoGroundFreePose = useAppStore((s) => s.autoGroundFreePose);
  const applyFreePoseSnapshot = useAppStore((s) => s.applyFreePoseSnapshot);

  const jp = freePose.jointPose;

  const applyDemoExercisePose = (preset: 'curl90' | 'hinge' | 'overhead' | 'bridge') => {
    const neutral = createNeutralJointPose();
    if (preset === 'curl90') {
      applyFreePoseSnapshot({
        ...freePose,
        pinFeet: true,
        loadPoint: 'both_hands',
        jointPose: {
          ...neutral,
          leftArmAbdDeg: 8,
          rightArmAbdDeg: 8,
          leftElbowFlexDeg: 90,
          rightElbowFlexDeg: 90,
        },
      });
    } else if (preset === 'hinge') {
      applyFreePoseSnapshot({
        ...freePose,
        pinFeet: true,
        loadPoint: 'both_hands',
        forceDirection: [0, -1, 0],
        jointPose: {
          ...neutral,
          hipsPos: [0, 0.89, -0.16],
          hipsPitchDeg: 52,
          spinePitchDeg: 3,
          neckPitchDeg: -22,
          leftHipFlexDeg: 70,
          rightHipFlexDeg: 70,
          leftKneeFlexDeg: 22,
          rightKneeFlexDeg: 22,
          leftAnkleDeg: -6,
          rightAnkleDeg: -6,
          leftArmPitchDeg: -56,
          rightArmPitchDeg: -56,
          leftArmAbdDeg: 8,
          rightArmAbdDeg: 8,
          leftElbowFlexDeg: 10,
          rightElbowFlexDeg: 10,
        },
      });
    } else if (preset === 'overhead') {
      applyFreePoseSnapshot({
        ...freePose,
        pinFeet: true,
        loadPoint: 'both_hands',
        forceDirection: [0, 1, 0],
        jointPose: {
          ...neutral,
          spinePitchDeg: -5,
          leftArmPitchDeg: -22,
          rightArmPitchDeg: -22,
          leftArmAbdDeg: 124,
          rightArmAbdDeg: 124,
          leftElbowFlexDeg: 12,
          rightElbowFlexDeg: 12,
        },
      });
    } else {
      // Glute bridge (仰卧臀桥)
      const supineBase = createBodyPosturePreset('supine').jointPose ?? neutral;
      applyFreePoseSnapshot({
        ...freePose,
        pinFeet: false,
        loadPoint: 'pelvis',
        forceDirection: [0, -1, 0],
        jointPose: {
          ...supineBase,
          rootPitchDeg: -72,
          hipsPitchDeg: -14,
          leftHipFlexDeg: 12,
          rightHipFlexDeg: 12,
          leftKneeFlexDeg: 92,
          rightKneeFlexDeg: 92,
          leftArmPitchDeg: 0,
          rightArmPitchDeg: 0,
          leftArmAbdDeg: 16,
          rightArmAbdDeg: 16,
          leftElbowFlexDeg: 10,
          rightElbowFlexDeg: 10,
        },
      });
      autoGroundFreePose();
    }
  };

  const activeSidePrefix = freePose.mirrorMode || editSide === 'left' ? 'left' : 'right';

  return (
    <div className="space-y-3.5 border-b border-slate-800/80 pb-4">
      {/* Body Posture Presets: Standing / Seated / Squat / Supine / Prone / Side-Lying */}
      <div>
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>基础体位一键切换（含趴下 / 仰躺 / 蹲坐）</span>
          </span>
          <button
            id="auto-ground-btn"
            type="button"
            onClick={autoGroundFreePose}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 transition"
            title="自动计算身体最低点并贴齐地面 Y=0"
          >
            <ArrowDownToLine className="w-3 h-3" />
            <span>智能贴地</span>
          </button>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {BODY_POSTURE_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              id={`posture-preset-${btn.id}`}
              type="button"
              onClick={() => applyBodyPosturePreset(btn.id)}
              className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800/85 hover:bg-sky-500/25 hover:border-sky-400/50 text-slate-200 border border-slate-700/75 transition"
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* Quick Biomechanics Test Postures */}
        <div className="grid grid-cols-4 gap-1.5 mt-1.5">
          <button
            id="demo-pose-curl90"
            type="button"
            onClick={() => applyDemoExercisePose('curl90')}
            className="px-2 py-1 rounded-md text-[10px] font-medium bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
          >
            屈肘 90°
          </button>
          <button
            id="demo-pose-hinge"
            type="button"
            onClick={() => applyDemoExercisePose('hinge')}
            className="px-2 py-1 rounded-md text-[10px] font-medium bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
          >
            俯身髋铰链
          </button>
          <button
            id="demo-pose-overhead"
            type="button"
            onClick={() => applyDemoExercisePose('overhead')}
            className="px-2 py-1 rounded-md text-[10px] font-medium bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
          >
            高举过顶
          </button>
          <button
            id="demo-pose-bridge"
            type="button"
            onClick={() => applyDemoExercisePose('bridge')}
            className="px-2 py-1 rounded-md text-[10px] font-medium bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
          >
            仰卧臀桥
          </button>
        </div>
      </div>

      {/* Collapsible Fine Joint Angle Editor (All 14 Bones / 28+ DOFs) */}
      <div className="bg-slate-900/70 border border-slate-800/90 rounded-xl overflow-hidden">
        <button
          id="toggle-fine-joint-panel"
          type="button"
          onClick={() => setFineOpen(!fineOpen)}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/60 transition"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            <span>精细关节角度调节（±1° 微调）</span>
          </span>
          {fineOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {fineOpen && (
          <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-slate-800/80">
            {/* Region Tabs + Side Selector when mirror is off */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-lg p-0.5 text-[11px]">
                {(
                  [
                    { id: 'posture', label: '体位' },
                    { id: 'torso', label: '躯干颈' },
                    { id: 'arms', label: '肩与肘' },
                    { id: 'legs', label: '髋膝踝' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    id={`fine-tab-${tab.id}`}
                    type="button"
                    onClick={() => setFineTab(tab.id)}
                    className={`px-2 py-1 rounded-md font-medium transition ${
                      fineTab === tab.id
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {(fineTab === 'arms' || fineTab === 'legs') && (
                <div className="text-[10px]">
                  {freePose.mirrorMode ? (
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/30">
                      左右同步镜像
                    </span>
                  ) : (
                    <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-md p-0.5">
                      <button
                        type="button"
                        onClick={() => setEditSide('left')}
                        className={`px-1.5 py-0.5 rounded ${
                          editSide === 'left'
                            ? 'bg-sky-500 text-slate-950 font-semibold'
                            : 'text-slate-400'
                        }`}
                      >
                        左侧
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditSide('right')}
                        className={`px-1.5 py-0.5 rounded ${
                          editSide === 'right'
                            ? 'bg-sky-500 text-slate-950 font-semibold'
                            : 'text-slate-400'
                        }`}
                      >
                        右侧
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Tab 1: Whole-Body Posture & Floor Offset */}
            {fineTab === 'posture' && (
              <div className="space-y-2">
                <AngleSliderRow
                  label="俯仰(躺/趴)"
                  angleKey="rootPitchDeg"
                  value={jp.rootPitchDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="侧翻(侧卧)"
                  angleKey="rootRollDeg"
                  value={jp.rootRollDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="全身朝向"
                  angleKey="rootYawDeg"
                  value={jp.rootYawDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-400 w-20 shrink-0">骨盆高度</span>
                  <input
                    type="range"
                    min={0.1}
                    max={1.2}
                    step={0.01}
                    value={Number(jp.hipsPos[1].toFixed(2))}
                    onChange={(e) => setHipsHeight(Number(e.target.value))}
                    className="studio-range flex-1"
                  />
                  <span className="font-mono text-slate-200 w-12 text-right tabular-nums">
                    {jp.hipsPos[1].toFixed(2)}m
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-400 w-20 shrink-0">离地偏移</span>
                  <input
                    type="range"
                    min={-0.15}
                    max={0.85}
                    step={0.01}
                    value={Number(jp.rootPos[1].toFixed(2))}
                    onChange={(e) => setRootHeight(Number(e.target.value))}
                    className="studio-range flex-1"
                  />
                  <span className="font-mono text-slate-200 w-12 text-right tabular-nums">
                    {jp.rootPos[1].toFixed(2)}m
                  </span>
                </div>
              </div>
            )}

            {/* Tab 2: Torso, Pelvis, Spine & Neck */}
            {fineTab === 'torso' && (
              <div className="space-y-2">
                <AngleSliderRow
                  label="髋铰链前倾"
                  angleKey="hipsPitchDeg"
                  value={jp.hipsPitchDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="骨盆侧倾"
                  angleKey="hipsRollDeg"
                  value={jp.hipsRollDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="腰胸椎屈伸"
                  angleKey="spinePitchDeg"
                  value={jp.spinePitchDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="腰胸椎侧屈"
                  angleKey="spineRollDeg"
                  value={jp.spineRollDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="腰胸椎旋转"
                  angleKey="spineYawDeg"
                  value={jp.spineYawDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="颈部俯仰"
                  angleKey="neckPitchDeg"
                  value={jp.neckPitchDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="颈部转头"
                  angleKey="neckYawDeg"
                  value={jp.neckYawDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="颈部侧倾"
                  angleKey="neckRollDeg"
                  value={jp.neckRollDeg}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
              </div>
            )}

            {/* Tab 3: Shoulders & Elbows */}
            {fineTab === 'arms' && (
              <div className="space-y-2">
                <AngleSliderRow
                  label="肩前屈/后伸"
                  angleKey={`${activeSidePrefix}ArmPitchDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}ArmPitchDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="肩外展/内收"
                  angleKey={`${activeSidePrefix}ArmAbdDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}ArmAbdDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="肩内外旋"
                  angleKey={`${activeSidePrefix}ArmYawDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}ArmYawDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="肘关节屈曲"
                  angleKey={`${activeSidePrefix}ElbowFlexDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}ElbowFlexDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
              </div>
            )}

            {/* Tab 4: Hips, Knees & Ankles */}
            {fineTab === 'legs' && (
              <div className="space-y-2">
                <AngleSliderRow
                  label="屈髋/伸髋"
                  angleKey={`${activeSidePrefix}HipFlexDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}HipFlexDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="髋外展/内收"
                  angleKey={`${activeSidePrefix}HipAbdDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}HipAbdDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="髋内外旋"
                  angleKey={`${activeSidePrefix}HipYawDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}HipYawDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="膝关节屈曲"
                  angleKey={`${activeSidePrefix}KneeFlexDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}KneeFlexDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
                <AngleSliderRow
                  label="踝跖屈/背屈"
                  angleKey={`${activeSidePrefix}AnkleDeg` as JointAngleKey}
                  value={jp[`${activeSidePrefix}AnkleDeg` as JointAngleKey]}
                  onChange={setJointAngle}
                  onNudge={nudgeJointAngle}
                />
              </div>
            )}

            <p className="text-[10px] text-slate-500">
              提示：点击右侧度数可直接归零；3D 拖拽球体与滑块实时双向同步。
            </p>
          </div>
        )}
      </div>

      {/* External Load Point & Resistance Vector Controls */}
      {analysisViewMode === 'activation' && (
        <div className="space-y-2.5 bg-slate-900/65 border border-rose-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-200 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-rose-400" />
              <span>外部阻力向量 F（亦可直接拖拽 3D 红箭头）</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {LOAD_POINT_OPTIONS.map((opt) => {
              const active = freePose.loadPoint === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`load-point-${opt.id}`}
                  type="button"
                  onClick={() => setLoadPoint(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                    active
                      ? 'bg-rose-500 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {freePose.loadPoint.includes('hand') && (
            <div className="space-y-2 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                总外力
                <input type="range" aria-label="总外力（牛顿）" className="min-w-0 flex-1 accent-rose-400" min={0} max={300} step={5}
                  value={freePose.externalForceN} onChange={e=>setExternalForce(Number(e.target.value))} />
                <span className="tabular-nums">{freePose.externalForceN} N</span>
              </label>
              {elbows.map(result=>(
                <details key={result.side}>
                  <summary className="cursor-pointer text-sky-200">
                    {result.side==='l'?'左':'右'}肘所需{result.requiredNm>=0?'屈':'伸'}力矩 {Math.abs(result.requiredNm).toFixed(2)} N·m
                    {Math.abs(result.residualNm)>0.01 && <span className="text-amber-300"> · 模型未平衡</span>}
                  </summary>
                  {result.muscles.map(m=>(<div key={m.muscleId} className="mt-1 flex flex-wrap justify-between gap-1">
                    <span>{MUSCLE_BY_ID[m.muscleId]?.name}</span>
                    <span>张力 {m.tensionN.toFixed(1)} N · 激活 {(m.activation*100).toFixed(0)}%</span>
                  </div>))}
                  <div>未平衡力矩 {Math.abs(result.residualNm).toFixed(2)} N·m</div>
                </details>
              ))}
              <p className="text-[11px] text-slate-400">静态肘部示例仅计手部外力，选择双手时平分负荷。展开查看按假设肌力上限估算的结果，不含自重与惯性。</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            {FORCE_DIR_PRESETS.map((preset) => {
              const active = isSameDirection(freePose.forceDirection, preset.dir);
              const Icon =
                preset.icon === 'down'
                  ? ArrowDown
                  : preset.icon === 'up'
                    ? ArrowUp
                    : preset.icon === 'back'
                      ? ArrowLeft
                      : ArrowRight;
              return (
                <button
                  key={preset.id}
                  id={`force-dir-${preset.id}`}
                  type="button"
                  onClick={() => setForceDirection(preset.dir)}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] border transition ${
                    active
                      ? 'bg-rose-500/20 border-rose-400/60 text-rose-100 font-semibold'
                      : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:bg-slate-700/80'
                  }`}
                >
                  <span className="flex items-center gap-1">
                    <Icon className="w-3 h-3 text-rose-400" />
                    <span>{preset.label}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">{preset.sublabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
