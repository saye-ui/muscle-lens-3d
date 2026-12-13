# MuscleLens 3D

浏览器零安装、打开即用的 3D 健身肌群发力与生物力学可视化 Web 应用。基于 React 18 + TypeScript + Three.js (`@react-three/fiber` / `drei`) + Zustand + Tailwind CSS 构建，内置真实 Z-Anatomy 蒙皮骨骼肌肉模型与实时 GPU 肌肉形变引擎。

---

## 功能与计算范围

- **预设动作**。12 个独立 GLB 动画按需加载，支持时间轴、倍速和动作切换。生成脚本会对其中 9 个动作烘焙握距或支撑点约束。
- **自由摆姿**。支持双手、双脚、骨盆、胸部、肘膝拖拽、6 种体位、关节微调和镜像。现有 14 个动画节点驱动姿态，加载主模型时增加腰椎、左右锁骨和肩胛骨共 5 个辅助节点。
- **肌肉形变**。25 组肌肉按左右侧分别计算 50 条路径。缩短和拉伸影响肌腹形变，双四元数蒙皮负责关节变形。支持骨骼透视、表层剥离和肌力线。网格体积仅做一阶补偿。
- **教学权重**。热力图展示动作表或规则估算的相对参与程度。没有有效评分时，预设模式显示固定参考，自由摆姿显示无可用评分。热力图百分比不能解释成测得的肌电、肌力或热量消耗。
- **静态肘部示例**。进入自由摆姿，选择「屈肘 90°」，切换单手或双手，调节总外力并展开肘部读数。该示例独立计算力矩、肌肉张力和未平衡力矩。实际人体负荷、全身动力学及肌肉主动驱动骨骼仍需进一步建模和验证。

[架构、假设与验收方法](docs/mechanics.md) 说明了各模块之间的数据流、回归测试和后续资产制作要求。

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
└── tests/                      # Vitest 单元测试和实际 GLB 回归测试
```

---

## 本地开发与验证

```bash
npm install
npm run dev          # 启动 Vite 开发服务器
npm test             # 运行全部测试
npm run typecheck    # TypeScript 严格类型检查
npm run build        # 类型检查 + 生产分包构建
npm run preview      # 启动生产构建本地预览

# 仅重新生成 12 个独立动作动画 GLB（保留现有 Z-Anatomy 主模型）
node scripts/generate-placeholder-assets.mjs --animations-only
```

Z-Anatomy 真实模型转换流程与映射规范详见 [scripts/blender/README.md](scripts/blender/README.md)。
