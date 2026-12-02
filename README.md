# MuscleLens 3D

浏览器零安装、打开即用的 3D 健身肌群发力可视化 Web 应用。

## 核心特性（Iteration 1–2）

- **25 组标准解剖肌群体系（表层 + 深层）**：内置全部 25 组（50 个 `<muscle_id>_l/_r` 网格）表层与深层肌群及 `bone_` 刚性骨骼层，支持加载期自动命名校验与控制台告警。
- **12 个高频健身动作与分离式动画轨道**：涵盖推 / 拉 / 下肢 / 核心与孤立四大模式，独立纯骨骼动画 `.glb` 按需懒加载缓存，支持切换平滑过渡（CrossFade）与动作模式筛选。
- **深色科技解剖工作室 & 表层幽灵剥离**：桌面 60/40、移动 55/45 响应式布局；主动肌（珊瑚红）、协同肌（琥珀橙）、稳定肌（青蓝）三级自发光热力；开启「表层剥离」可将表层肌群褪隐为 6% 幽灵轮廓并穿透射线直接点选深层肌群，点击右侧「深层」卡片自动联动剥离与镜头运镜。
- **Z-Anatomy Blender 4.x 自动化管线**：提供 `scripts/blender/` 四段式无头批处理脚本（清理合并、减面、权重传递绑骨、校验导出），替换 `public/models/human_muscles_v1.glb` 即可零代码改动升级至真实 Z-Anatomy 蒙皮模型（原生兼容 `SkinnedMesh`）。

## 本地运行

```bash
npm install
npm run gen:assets   # 生成 25 组双层占位主模型（标准 + Draco）与 12 个独立动画 GLB
npm run dev          # 启动开发服务器
npm test             # 运行数据完整性、GLB 资产、Blender 映射与渲染引擎单元测试
npm run build        # 类型检查 + 生产分包构建
```

Z-Anatomy 真实模型转换流程详见 [scripts/blender/README.md](scripts/blender/README.md)。
