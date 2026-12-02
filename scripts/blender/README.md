# Z-Anatomy Blender 4.x 自动化资产管线

本目录提供将开源解剖工程 **Z-Anatomy (CC-BY-SA)** 转换为 MuscleLens 3D 标准 `.glb` 资产的四段式无头批处理脚本。前端代码与模型文件完全解耦——运行完四步并替换 `public/models/human_muscles_v1.glb` 即可实现零代码改动的解剖模型热升级。

## 前置准备

1. 安装 **Blender 4.x**（确保 `blender` 命令在 `PATH` 中）。
2. 下载开源 Z-Anatomy `.blend` 工程文件（CC-BY-SA）。
3. 准备一个标准人形带骨素体 `.fbx` / `.glb`（可从 Mixamo 或 AccuRIG 免费生成 Humanoid 骨架与基础权重）。

## 四步执行流水线

```bash
# Step 1: 清理神经/血管/内脏/皮肤，按 muscle_mapping.json 合并 25 组核心肌群（50 个 _l/_r 网格）并为骨骼加 bone_ 前缀
blender -b /path/to/Z-Anatomy.blend -P scripts/blender/01_clean_and_merge.py -- \
  --output /tmp/ml_01_cleaned.blend

# Step 2: 批量减面至约 100,000 三角面（满足移动端浏览器 60 FPS 预算）并修复法线
blender -b /tmp/ml_01_cleaned.blend -P scripts/blender/02_decimate_and_uv.py -- \
  --output /tmp/ml_02_decimated.blend --target-tris 100000

# Step 3: 对齐 Mixamo / AccuRIG 素体，向肌肉网格传递蒙皮权重，骨骼刚性父级绑定防变形
blender -b /tmp/ml_02_decimated.blend -P scripts/blender/03_transfer_weights.py -- \
  --proxy /path/to/humanoid_proxy.fbx --output /tmp/ml_03_rigged.blend

# Step 4: 执行 25 组命名完整性校验并导出标准 GLB + Draco 压缩版（< 15 MB）
blender -b /tmp/ml_03_rigged.blend -P scripts/blender/04_export_glb.py -- \
  --output public/models/human_muscles_v1.glb --draco
```

## 热替换验收

导出完成后，直接在项目根目录运行：

```bash
npm test
```

`tests/glbAssets.test.ts` 会自动校验导出模型是否完整覆盖 25 组标准 `<muscle_id>_l` / `<muscle_id>_r` 网格与骨骼层，且前端运行期会在浏览器控制台输出任何未命中 `muscles.json` 的网格告警。
