"""
Stage 3: Proxy Weight Transfer Rigging.
Imports a rigged humanoid proxy (.fbx/.glb from Mixamo or AccuRIG), aligns it to
the Z-Anatomy bounds, transfers vertex weights to all muscle meshes via Data
Transfer, and rigidly bone-parents every bone_* mesh so bones never deform.

Usage:
  blender -b /tmp/02_decimated.blend -P scripts/blender/03_transfer_weights.py -- \
    --proxy /path/to/mixamo_proxy.fbx --output /tmp/03_rigged.blend
"""

import argparse
import os
import sys

import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Transfer humanoid rig weights to Z-Anatomy meshes")
    parser.add_argument("--proxy", required=True, help="Path to Mixamo/AccuRIG rigged proxy (.fbx or .glb)")
    parser.add_argument("--output", required=True, help="Output .blend path")
    return parser.parse_args(argv)


def import_proxy(filepath):
    before = set(bpy.data.objects)
    ext = os.path.splitext(filepath)[1].lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=filepath)
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=filepath)
    else:
        raise ValueError(f"Unsupported proxy format: {ext}")
    imported = [obj for obj in bpy.data.objects if obj not in before]
    armature = next((obj for obj in imported if obj.type == "ARMATURE"), None)
    proxy_meshes = [obj for obj in imported if obj.type == "MESH"]
    if not armature or not proxy_meshes:
        raise RuntimeError("Proxy file must contain an Armature and at least one rigged Mesh")
    return armature, proxy_meshes


def world_bbox(objs):
    min_v = Vector((float("inf"), float("inf"), float("inf")))
    max_v = Vector((float("-inf"), float("-inf"), float("-inf")))
    for obj in objs:
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            min_v.x, min_v.y, min_v.z = min(min_v.x, wc.x), min(min_v.y, wc.y), min(min_v.z, wc.z)
            max_v.x, max_v.y, max_v.z = max(max_v.x, wc.x), max(max_v.y, wc.y), max(max_v.z, wc.z)
    return min_v, max_v


def nearest_bone_name(armature, world_point):
    best_name = None
    best_dist = float("inf")
    for bone in armature.data.bones:
        mid = armature.matrix_world @ ((bone.head_local + bone.tail_local) * 0.5)
        dist = (mid - world_point).length
        if dist < best_dist:
            best_dist = dist
            best_name = bone.name
    return best_name


def main():
    args = parse_args()
    anatomy_meshes = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    armature, proxy_meshes = import_proxy(args.proxy)

    # Align proxy height & ground plane to Z-Anatomy bounds
    anat_min, anat_max = world_bbox(anatomy_meshes)
    prox_min, prox_max = world_bbox(proxy_meshes)
    anat_height = max(0.01, anat_max.z - anat_min.z)
    prox_height = max(0.01, prox_max.z - prox_min.z)
    scale_factor = anat_height / prox_height
    armature.scale = armature.scale * scale_factor
    bpy.context.view_layer.update()

    prox_min2, prox_max2 = world_bbox(proxy_meshes)
    anat_center_xy = Vector(((anat_min.x + anat_max.x) * 0.5, (anat_min.y + anat_max.y) * 0.5, anat_min.z))
    prox_center_xy = Vector(((prox_min2.x + prox_max2.x) * 0.5, (prox_min2.y + prox_max2.y) * 0.5, prox_min2.z))
    armature.location += anat_center_xy - prox_center_xy
    bpy.context.view_layer.update()

    # Join proxy meshes into a single clean donor surface for Data Transfer
    bpy.ops.object.select_all(action="DESELECT")
    for pm in proxy_meshes:
        pm.select_set(True)
    bpy.context.view_layer.objects.active = proxy_meshes[0]
    if len(proxy_meshes) > 1:
        bpy.ops.object.join()
    proxy_donor = bpy.context.view_layer.objects.active

    muscle_count = 0
    bone_count = 0

    for obj in anatomy_meshes:
        if obj.name.lower().startswith("bone_"):
            # Rigid Bone Parent so bones never bend/soften during motion
            bmin, bmax = world_bbox([obj])
            bone_name = nearest_bone_name(armature, (bmin + bmax) * 0.5)
            obj.parent = armature
            obj.parent_type = "BONE"
            obj.parent_bone = bone_name
            obj.matrix_parent_inverse = (
                armature.matrix_world @ armature.pose.bones[bone_name].matrix
            ).inverted()
            bone_count += 1
        else:
            # Smooth weight transfer onto muscles
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj

            dt = obj.modifiers.new(name="ML_WeightTransfer", type="DATA_TRANSFER")
            dt.object = proxy_donor
            dt.use_vert_data = True
            dt.data_types_verts = {"VGROUP_WEIGHTS"}
            dt.vert_mapping = "POLYINTERP_NEAREST"
            bpy.ops.object.datalayout_transfer(modifier=dt.name)
            bpy.ops.object.modifier_apply(modifier=dt.name)

            arm_mod = obj.modifiers.new(name="Armature", type="ARMATURE")
            arm_mod.object = armature
            obj.parent = armature
            muscle_count += 1

    # Remove temporary proxy donor mesh (keep Armature)
    bpy.data.objects.remove(proxy_donor, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=args.output)
    print(
        f"[03_transfer_weights] Rigged {muscle_count} muscles (Data Transfer) + "
        f"{bone_count} rigid bones -> saved {args.output}"
    )


if __name__ == "__main__":
    main()
