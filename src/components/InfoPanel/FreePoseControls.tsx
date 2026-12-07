import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Compass, Move3d, Sparkles } from 'lucide-react';
import { createRestFreePose } from '../../engine/ikController';
import { useAppStore } from '../../store/useAppStore';
import type { LoadPointId, Vec3Tuple } from '../../types/anatomy';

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
  { id: 'down', label: '↓ 重力向下', sublabel: '哑铃/杠铃', dir: [0, -1, 0], icon: 'down' },
  { id: 'up', label: '↑ 向上拉力', sublabel: '下拉/下压', dir: [0, 1, 0], icon: 'up' },
  { id: 'back', label: '← 向后推阻', sublabel: '前推/推胸', dir: [0, 0, -1], icon: 'back' },
  { id: 'front', label: '→ 向前拉阻', sublabel: '坐姿划船', dir: [0, 0, 1], icon: 'front' },
];

function isSameDirection(a: Vec3Tuple, b: Vec3Tuple): boolean {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return dot > 0.94;
}

export function FreePoseControls() {
  const freePose = useAppStore((s) => s.freePose);
  const analysisViewMode = useAppStore((s) => s.analysisViewMode);

  const setLoadPoint = useAppStore((s) => s.setLoadPoint);
  const setForceDirection = useAppStore((s) => s.setForceDirection);
  const setTorsoPitchDeg = useAppStore((s) => s.setTorsoPitchDeg);
  const setSpineFlexDeg = useAppStore((s) => s.setSpineFlexDeg);
  const applyFreePoseSnapshot = useAppStore((s) => s.applyFreePoseSnapshot);

  // Quick interactive demo postures for instant biomechanics exploration
  const applyDemoPose = (preset: 'curl90' | 'hinge' | 'squat' | 'overhead') => {
    const base = createRestFreePose();
    if (preset === 'curl90') {
      applyFreePoseSnapshot({
        ...base,
        mirrorMode: true,
        pinFeet: true,
        loadPoint: 'both_hands',
        forceDirection: freePose.forceDirection,
        targets: {
          ...base.targets,
          leftHand: [0.24, 1.17, 0.27],
          rightHand: [-0.24, 1.17, 0.27],
        },
      });
    } else if (preset === 'hinge') {
      applyFreePoseSnapshot({
        ...base,
        mirrorMode: true,
        pinFeet: true,
        torsoPitchDeg: 52,
        spineFlexDeg: 3,
        loadPoint: 'both_hands',
        forceDirection: [0, -1, 0],
        targets: {
          ...base.targets,
          hips: [0, 0.88, -0.16],
          leftHand: [0.24, 0.7, 0.34],
          rightHand: [-0.24, 0.7, 0.34],
        },
      });
    } else if (preset === 'squat') {
      applyFreePoseSnapshot({
        ...base,
        mirrorMode: true,
        pinFeet: true,
        torsoPitchDeg: 24,
        spineFlexDeg: 3,
        loadPoint: 'shoulders',
        forceDirection: [0, -1, 0],
        targets: {
          ...base.targets,
          hips: [0, 0.62, -0.15],
          leftHand: [0.34, 1.16, 0.02],
          rightHand: [-0.34, 1.16, 0.02],
        },
      });
    } else {
      applyFreePoseSnapshot({
        ...base,
        mirrorMode: true,
        pinFeet: true,
        loadPoint: 'both_hands',
        forceDirection: [0, 1, 0],
        targets: {
          ...base.targets,
          leftHand: [0.46, 1.88, 0.12],
          rightHand: [-0.46, 1.88, 0.12],
        },
      });
    }
  };

  return (
    <div className="space-y-4 border-b border-slate-800/80 pb-4">
      {/* Quick Demo Postures */}
      <div>
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>快捷测试姿态（一键体验实时引擎）</span>
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          <button
            id="demo-pose-curl90"
            type="button"
            onClick={() => applyDemoPose('curl90')}
            className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/70 transition"
          >
            屈肘 90°
          </button>
          <button
            id="demo-pose-hinge"
            type="button"
            onClick={() => applyDemoPose('hinge')}
            className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/70 transition"
          >
            俯身髋铰链
          </button>
          <button
            id="demo-pose-squat"
            type="button"
            onClick={() => applyDemoPose('squat')}
            className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/70 transition"
          >
            深蹲底部
          </button>
          <button
            id="demo-pose-overhead"
            type="button"
            onClick={() => applyDemoPose('overhead')}
            className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/70 transition"
          >
            高举过顶
          </button>
        </div>
      </div>

      {/* Torso Pitch & Spine Flex Sliders */}
      <div className="space-y-2.5 bg-slate-900/65 border border-slate-800/90 rounded-xl p-3">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
          <Move3d className="w-3.5 h-3.5 text-amber-400" />
          <span>躯干俯仰微调（配合 3D 球体拖拽）</span>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="torso-pitch-slider" className="text-slate-400 shrink-0">
            髋铰链前倾
          </label>
          <input
            id="torso-pitch-slider"
            type="range"
            min={-15}
            max={75}
            value={Math.round(freePose.torsoPitchDeg)}
            onChange={(e) => setTorsoPitchDeg(Number(e.target.value))}
            className="studio-range flex-1"
          />
          <span className="font-mono text-slate-200 w-10 text-right tabular-nums">
            {Math.round(freePose.torsoPitchDeg)}°
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="spine-flex-slider" className="text-slate-400 shrink-0">
            腰胸椎屈伸
          </label>
          <input
            id="spine-flex-slider"
            type="range"
            min={-15}
            max={20}
            value={Math.round(freePose.spineFlexDeg)}
            onChange={(e) => setSpineFlexDeg(Number(e.target.value))}
            className="studio-range flex-1"
          />
          <span className="font-mono text-slate-200 w-10 text-right tabular-nums">
            {Math.round(freePose.spineFlexDeg)}°
          </span>
        </div>
      </div>

      {/* External Load Point & Resistance Vector Controls (relevant to Activation View) */}
      {analysisViewMode === 'activation' && (
        <div className="space-y-2.5 bg-slate-900/65 border border-rose-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-rose-200 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-rose-400" />
              <span>外部阻力向量 F（亦可直接拖拽 3D 红箭头）</span>
            </span>
          </div>

          {/* Contact / Load Point */}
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

          {/* Quick Direction Buttons */}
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
                    <span>{preset.label.slice(2)}</span>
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
