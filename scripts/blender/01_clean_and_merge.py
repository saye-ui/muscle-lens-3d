"""
Stage 1: Clean Z-Anatomy non-musculoskeletal layers and merge muscles into
MuscleLens 3D's 25 canonical <muscle_id>_l / <muscle_id>_r groups.

Usage:
  blender -b z_anatomy.blend -P scripts/blender/01_clean_and_merge.py -- \
    --output /tmp/01_cleaned.blend
"""

import argparse
import json
import os
import re
import sys
from collections import defaultdict

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Clean Z-Anatomy and merge 25 muscle groups")
    parser.add_argument("--output", required=True, help="Output .blend path")
    parser.add_argument(
        "--mapping",
        default=os.path.join(os.path.dirname(__file__), "muscle_mapping.json"),
        help="Path to muscle_mapping.json",
    )
    return parser.parse_args(argv)


def detect_side(obj, side_patterns):
    name = obj.name.lower()
    for side in ("l", "r"):
        for pat in side_patterns[side]:
            if re.search(pat, name, re.IGNORECASE):
                return side
    # Fallback: anatomical left is +X in Blender front-facing humanoids
    world_center_x = obj.matrix_world.translation.x
    return "l" if world_center_x >= 0 else "r"


def match_muscle_id(name, compiled_rules):
    lower = name.lower()
    for muscle_id, patterns in compiled_rules:
        for pat in patterns:
            if pat.search(lower):
                return muscle_id
    return None


def collection_hierarchy_names(obj):
    names = []
    for col in obj.users_collection:
        names.append(col.name.lower())
    return names


def join_objects(objs, target_name, target_collection):
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.hide_viewport = False
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = target_name
    joined.data.name = f"{target_name}_mesh"
    for col in list(joined.users_collection):
        col.objects.unlink(joined)
    target_collection.objects.link(joined)
    return joined


def main():
    args = parse_args()
    with open(args.mapping, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)

    drop_tokens = [t.lower() for t in cfg["dropCollections"]]
    compiled_rules = [
        (mid, [re.compile(p, re.IGNORECASE) for p in pats])
        for mid, pats in cfg["muscles"].items()
    ]

    muscle_col = bpy.data.collections.new("MuscleLens_Muscles")
    bone_col = bpy.data.collections.new("MuscleLens_Bones")
    bpy.context.scene.collection.children.link(muscle_col)
    bpy.context.scene.collection.children.link(bone_col)

    grouped_muscles = defaultdict(list)
    misc_muscles = []
    bone_objs = []
    to_delete = []

    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            to_delete.append(obj)
            continue

        col_names = collection_hierarchy_names(obj)
        if any(tok in cn for cn in col_names for tok in drop_tokens):
            to_delete.append(obj)
            continue

        muscle_id = match_muscle_id(obj.name, compiled_rules)
        if muscle_id:
            side = detect_side(obj, cfg["sidePatterns"])
            grouped_muscles[f"{muscle_id}_{side}"].append(obj)
            continue

        is_skeleton = any("skelet" in cn or "bone" in cn for cn in col_names) or any(
            kw in obj.name.lower()
            for kw in ("bone", "femur", "tibia", "fibula", "humerus", "radius", "ulna", "rib", "vertebra", "skull", "cranium", "pelvis", "ilium", "sacrum", "clavicle", "scapula", "sternum", "patella")
        )
        if is_skeleton:
            bone_objs.append(obj)
            continue

        is_muscle_col = any("musc" in cn or "myolog" in cn for cn in col_names)
        if is_muscle_col:
            misc_muscles.append(obj)
        else:
            to_delete.append(obj)

    for obj in to_delete:
        bpy.data.objects.remove(obj, do_unlink=True)

    for target_name, objs in sorted(grouped_muscles.items()):
        join_objects(objs, target_name, muscle_col)

    if misc_muscles:
        join_objects(misc_muscles, "misc_muscles", muscle_col)

    for idx, bone_obj in enumerate(bone_objs):
        clean_name = re.sub(r"[^a-z0-9_]+", "_", bone_obj.name.lower()).strip("_")
        if not clean_name.startswith("bone_"):
            clean_name = f"bone_{clean_name or idx}"
        bone_obj.name = clean_name
        for col in list(bone_obj.users_collection):
            col.objects.unlink(bone_obj)
        bone_col.objects.link(bone_obj)

    bpy.ops.outliner.orphans_purge(do_recursive=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=args.output)
    print(
        f"[01_clean_and_merge] Saved {args.output} "
        f"(muscle_groups={len(grouped_muscles)}, bones={len(bone_objs)}, misc={len(misc_muscles)})"
    )


if __name__ == "__main__":
    main()
