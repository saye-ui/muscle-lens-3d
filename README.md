# MuscleLens 3D

浏览器零安装、打开即用的 3D 健身肌群发力与生物力学可视化 Web 应用。基于 React 18 + TypeScript + Three.js (`@react-three/fiber` / `drei`) + Zustand + Tailwind CSS 构建，内置真实 Z-Anatomy 蒙皮骨骼肌肉模型与实时 GPU 肌肉形变引擎。

---

## 当前演进进度（Roadmap & Status）

| 迭代阶段 | 核心里程碑 | 当前状态 |
|---|---|---|
| **Iteration 1–2** | 真实 Z-Anatomy 25 组表/深层蒙皮模型、12 个高频动作分离动画轨、深色解剖工作室 UI、表层幽灵剥离 | ✅ 已完成 |
| **Iteration 3** | 自由摆姿模式（14 骨统一 FK+IK、10 个 3D 拖拽球、6 种基础体位、±1° 精细滑块）、25 肌实时拉伸监测、3D 阻力箭头与全链路力矩发力估算 | ✅ 已完成 |
| **Iteration 3.5A** | GPU 双四元数蒙皮（DQS）消除关节塌陷、加载期跨关节平滑权重、GPU 姿态空间三角肌穹顶隆起（PSD）、体积守恒肌腹收缩隆起与 3D 肌力线（Line of Pull） | ✅ 已完成 |
| **Iteration 3.5B** | 「以肌驱骨」正向肌动学模拟：拖拽肌群发力滑块，由肌肉收缩张力与力矩矩阵主动拉动骨骼转动 | 🔜 下一阶段 |
| **Iteration 4** | 扩展至 24+ 动作与变式对照、URL 状态分享、第三方 GLB 模型热替换 CLI 校验器 | 📋 规划中 |

---

## 核心功能特性

### 1. 真实 Z-Anatomy 解剖模型与 12 动作库（Iteration 1–2）
- **25 组标准解剖肌群（16 表层 + 9 深层）**：共 50 个对称蒙皮网格（`<muscle_id>_l/_r`）及刚性骨骼层（`bone_*`），主模型 `public/models/human_muscles_v1.glb`（2.27 MB，零 Worker CSP 兼容；另附 423 KB Draco 版），加载期自动校验网格命名、修复负缩放镜像法线并输出告警。
- **12 个高频健身动作与分离式动画轨**：覆盖垂直/水平推、垂直/水平拉、下肢铰链/蹲、核心与孤立动作；12 个独立纯骨骼动画 `.glb` 按需懒加载缓存，支持 CrossFade 平滑过渡、时间轴拖拽、倍速调节与动作模式/目标肌群双维度筛选。
- **表层幽灵剥离与三级发力热力**：主动肌（珊瑚红）、协同肌（琥珀橙）、稳定肌（青蓝）三级高亮；支持半透明骨骼层、隐藏未参与肌群，以及「表层剥离」一键将表层肌群褪隐为幽灵轮廓并穿透射线直选深层肌群（点击深层/表层肌群卡片自动智能联动切换）。

### 2. 自由摆姿与实时生物力学评估引擎（Iteration 3）
- **14 骨统一 FK + IK 摆姿系统**：支持 10 个 3D 交互控制球（双手、双脚、骨盆、胸躯干倾角及可显隐肘/膝控制球）、6 种基础体位一键切换（站姿、蹲坐、全深蹲、仰躺、趴下、侧卧 + 智能贴地防穿模）、一键导入当前预置动作定格，以及按部位分组的 **±1° 精细关节角滑块** 与左右镜像对称开关。
- **25 组肌群实时几何拉伸/缩短监测**：基于 `src/data/muscleAnchors.json` 解剖起止点计算全 25 组肌群实时形变率（被拉伸 / 缩短位），支持在预置动作与自由摆姿间无缝切换「发力热力视图」与「拉伸 / 缩短视图」。
- **可拖拽 3D 外力矢量与动态力矩估算**：自由摆姿下可拖拽 3D 红色阻力箭头实时调整重力/器械受力方向，结合 `torqueRules.json` 与 `exerciseLoads.json` 实时反推主动/协同/稳定肌群参与占比（预置动作亦支持在「教学占比」与「实时动态占比」间切换）。

### 3. GPU 肌肉形变与 3D 肌力线引擎（Iteration 3.5A）
- **GPU 双四元数蒙皮（DQS）与平滑权重**：在 [`src/engine/muscleDeformer.ts`](src/engine/muscleDeformer.ts) 中以 Shepperd 四分支双四元数蒙皮替换 Three.js 默认线性混合蒙皮（LBS），消除 120° 大角度关节弯曲的 50% 半径塌陷；加载期自动执行跨关节权重平滑（肩帽全跨度随动曲线 + 四肢 1D 高斯滤波）消除肘/膝/肩折痕断崖。
- **姿态无关 GPU 三角肌穹顶隆起（PSD Dome Lift）**：着色器依据躯干与上臂相对上举角 `armElev` 自动施加外上方穹顶隆起（垂臂静息严格为 0，锁骨/肩峰/肱骨端 100% 贴骨锁定，仰躺/趴下自动跟随躯干旋转），消除举臂时三角肌前/中/后束凹陷弯折。
- **连续体积守恒肌腹鼓起与 3D 肌力线**：基于 $C^\infty$ 连续发力包络与时间指数阻尼驱动绑定态法线方向的肌腹收缩隆起（右侧支持 `0%–180%` 强度调节），并可一键叠加 3D 肌力线（起止点锚球 + 沿纤维收缩方向的牵拉箭头）。

---

## 目录结构

```text
├── public/models/              # 主模型 human_muscles_v1.glb (.draco.glb) 与 12 个独立动作动画 GLB
├── scripts/
│   ├── blender/                # Z-Anatomy FBX -> 25 肌群蒙皮 GLB 自动化处理与校验脚本
│   └── generate-placeholder-assets.mjs  # 动画轨道与占位资产生成脚本（支持 --animations-only）
├── src/
│   ├── data/                   # muscles.json, exercises.json, muscleAnchors.json, torqueRules.json, exerciseLoads.json
│   ├── engine/                 # meshValidator, materialController, muscleDeformer (DQS+PSD), ikController, stretchCalculator, torqueEstimator
│   ├── store/                  # Zustand 全局状态管理 (useAppStore.ts)
│   └── components/             # Header, Viewport3D (AnatomyScene, PoseGizmos, LineOfPullOverlay), InfoPanel, FreePoseControls, AnimationHud
└── tests/                      # 8 组 Vitest 单元测试套件（38 项用例：数据完整性、GLB 资产、DQS/形变、IK/拉伸/力矩、UI 状态）
```

---

## 本地开发与验证

```bash
npm install
npm run dev          # 启动 Vite 开发服务器
npm test             # 运行全部 8 组单元测试（38/38）
npm run typecheck    # TypeScript 严格类型检查
npm run build        # 类型检查 + 生产分包构建
npm run preview      # 启动生产构建本地预览

# 仅重新生成 12 个独立动作动画 GLB（保留现有 Z-Anatomy 主模型）
node scripts/generate-placeholder-assets.mjs --animations-only
```

Z-Anatomy 真实模型转换流程与映射规范详见 [scripts/blender/README.md](scripts/blender/README.md)。
