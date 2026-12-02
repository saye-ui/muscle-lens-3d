"""
Stage 2: Batch decimate merged Z-Anatomy muscle & bone meshes to stay within
the 80k-120k triangle mobile WebGL budget and recalculate smooth normals.

Usage:
  blender -b /tmp/01_cleaned.blend -P scripts/blender/02_decimate_and_uv.py -- \
    --output /tmp/02_decimated.blend --target-tris 100000
"""

import argparse
import os
import sys

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Decimate Z-Anatomy meshes to target triangle budget")
    parser.add_argument("--output", required=True, help="Output .blend path")
    parser.add_argument("--target-tris", type=int, default=100000, help="Target total triangle budget (default: 100000)")
    parser.add_argument("--min-ratio", type=float, default=0.08, help="Minimum decimate ratio per mesh")
    return parser.parse_args(argv)


def count_tris(mesh_obj):
    mesh_obj.data.calc_loop_triangles()
    return len(mesh_obj.data.loop_triangles)


def main():
    args = parse_args()
    mesh_objs = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    total_before = sum(count_tris(obj) for obj in mesh_objs)
    if total_before == 0:
        raise RuntimeError("No mesh triangles found in scene")

    global_ratio = min(1.0, max(args.min_ratio, args.target_tris / float(total_before)))
    print(f"[02_decimate_and_uv] Initial triangles: {total_before:,}, applying ratio={global_ratio:.3f}")

    for obj in mesh_objs:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        # Preserve more silhouette detail on canonical muscles vs background/bones
        local_ratio = global_ratio
        if obj.name == "misc_muscles":
            local_ratio = max(args.min_ratio, global_ratio * 0.65)

        if local_ratio < 0.995:
            mod = obj.modifiers.new(name="ML_Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = local_ratio
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

        # Clean loose vertices and enforce smooth shading
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.delete_loose()
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.shade_smooth()

    total_after = sum(count_tris(obj) for obj in mesh_objs)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=args.output)
    print(f"[02_decimate_and_uv] Final triangles: {total_after:,} -> saved {args.output}")


if __name__ == "__main__":
    main()
