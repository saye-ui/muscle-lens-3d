"""
Stage 4: Validate canonical 25-muscle naming (<muscle_id>_l / <muscle_id>_r)
and export production GLB + optional Draco-compressed GLB (< 15 MB).

Usage:
  blender -b /tmp/03_rigged.blend -P scripts/blender/04_export_glb.py -- \
    --output public/models/human_muscles_v1.glb --draco
"""

import argparse
import json
import os
import subprocess
import sys

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Validate MuscleLens 3D naming and export GLB")
    parser.add_argument("--output", required=True, help="Output standard .glb path")
    parser.add_argument(
        "--mapping",
        default=os.path.join(os.path.dirname(__file__), "muscle_mapping.json"),
        help="Path to muscle_mapping.json",
    )
    parser.add_argument(
        "--draco",
        action="store_true",
        help="Also emit a Draco-compressed .draco.glb via gltf-transform",
    )
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if any of the 25 muscle pairs are missing")
    return parser.parse_args(argv)


def main():
    args = parse_args()
    with open(args.mapping, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)

    expected_ids = sorted(cfg["muscles"].keys())
    mesh_names = {obj.name for obj in bpy.data.objects if obj.type == "MESH"}

    missing = []
    for mid in expected_ids:
        for side in ("l", "r"):
            target = f"{mid}_{side}"
            if target not in mesh_names:
                missing.append(target)

    bone_count = sum(1 for n in mesh_names if n.lower().startswith("bone_"))
    print(f"[04_export_glb] Meshes: {len(mesh_names)} | Bones: {bone_count} | Missing muscles: {len(missing)}")
    if missing:
        print("[04_export_glb] WARNING missing canonical meshes:", ", ".join(missing))
        if args.strict:
            sys.exit(1)

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_skins=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )
    size_mb = os.path.getsize(args.output) / (1024 * 1024)
    print(f"[04_export_glb] Exported standard GLB: {args.output} ({size_mb:.2f} MB)")

    if args.draco:
        base, ext = os.path.splitext(args.output)
        draco_out = f"{base}.draco{ext}"
        cmd = ["npx", "@gltf-transform/cli", "draco", args.output, draco_out]
        subprocess.run(cmd, check=True)
        draco_mb = os.path.getsize(draco_out) / (1024 * 1024)
        print(f"[04_export_glb] Exported Draco GLB: {draco_out} ({draco_mb:.2f} MB)")


if __name__ == "__main__":
    main()
