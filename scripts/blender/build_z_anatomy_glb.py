"""
End-to-end headless Blender 4.x builder that converts official Z-Anatomy
MuscularSystem100.fbx + SkeletalSystem100.fbx into MuscleLens 3D's rigged
25-muscle + 13-bone-segment production GLB (standard + Draco).

Usage:
  blender -b --factory-startup -P scripts/blender/build_z_anatomy_glb.py -- \
    --muscles /tmp/z-anatomy/MuscularSystem100.fbx \
    --skeleton /tmp/z-anatomy/SkeletalSystem100.fbx \
    --output public/models/human_muscles_v1.glb \
    --target-muscle-tris 36000 \
    --target-bone-tris 18000
"""

import argparse
import json
import os
import re
import sys
from collections import defaultdict

import bpy
from mathutils import Matrix, Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build rigged Z-Anatomy GLB for MuscleLens 3D")
    parser.add_argument("--muscles", required=True, help="Path to MuscularSystem100.fbx")
    parser.add_argument("--skeleton", required=True, help="Path to SkeletalSystem100.fbx")
    parser.add_argument("--output", required=True, help="Output standard .glb path")
    parser.add_argument(
        "--mapping",
        default=os.path.join(os.path.dirname(__file__), "muscle_mapping.json"),
        help="Path to muscle_mapping.json",
    )
    parser.add_argument("--target-muscle-tris", type=int, default=36000)
    parser.add_argument("--target-bone-tris", type=int, default=18000)
    return parser.parse_args(argv)


def smoothstep(edge0, edge1, x):
    if abs(edge1 - edge0) < 1e-6:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def world_bbox(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            min_v.x, min_v.y, min_v.z = min(min_v.x, wc.x), min(min_v.y, wc.y), min(min_v.z, wc.z)
            max_v.x, max_v.y, max_v.z = max(max_v.x, wc.x), max(max_v.y, wc.y), max(max_v.z, wc.z)
    return min_v, max_v


def obj_world_center(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    return sum(pts, Vector()) / 8.0


def count_tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def clean_and_validate_mesh(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    # Clear stale FBX custom split normals / color attributes that break Blender 4 glTF export
    if hasattr(obj.data, "use_auto_smooth"):
        obj.data.use_auto_smooth = False
    while len(obj.data.uv_layers) > 0:
        obj.data.uv_layers.remove(obj.data.uv_layers[0])
    for attr in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(attr)
    obj.data.materials.clear()
    try:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception:
        pass
    obj.data.validate(verbose=False, clean_customdata=True)
    obj.data.update()


def join_objects(objs, name):
    for obj in objs:
        obj.data.validate(verbose=False, clean_customdata=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.hide_viewport = False
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    clean_and_validate_mesh(joined)
    return joined


def bake_world_into_vertices(objs):
    bpy.context.view_layer.update()
    for obj in objs:
        if obj.data and obj.data.users > 1:
            obj.data = obj.data.copy()
        mw = obj.matrix_world.copy()
        obj.data.transform(mw)
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        obj.data.update()
    bpy.context.view_layer.update()


def transform_mesh_vertices(objs, matrix):
    for obj in objs:
        obj.data.transform(matrix)
        obj.data.update()
    bpy.context.view_layer.update()


def decimate_group(objs, target_tris, min_ratio=0.015):
    total_before = sum(count_tris(o) for o in objs)
    if total_before <= target_tris or total_before == 0:
        for obj in objs:
            clean_and_validate_mesh(obj)
        return total_before

    ratio = max(min_ratio, min(1.0, target_tris / float(total_before)))
    print(f"  Decimating {len(objs)} meshes: {total_before:,} -> target ~{target_tris:,} (ratio={ratio:.4f})")

    for obj in objs:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        tris = count_tris(obj)
        # Keep small deep muscles recognizable (never collapse below ~360 tris)
        mesh_ratio = max(ratio, min(1.0, 360.0 / max(1, tris)))
        if mesh_ratio < 0.98:
            mod = obj.modifiers.new(name="ML_Decimate", type="DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = mesh_ratio
            mod.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.delete_loose()
        bpy.ops.mesh.dissolve_degenerate(threshold=1e-5)
        bpy.ops.mesh.quads_convert_to_tris()
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.shade_smooth()
        clean_and_validate_mesh(obj)

    total_after = sum(count_tris(o) for o in objs)
    print(f"  Result triangles: {total_after:,}")
    return total_after


def classify_bone_segment(obj, joint_z):
    name = obj.name.lower()
    center = obj_world_center(obj)
    side = "l" if (re.search(r"[._-]l$", name) or (not re.search(r"[._-]r$", name) and center.x >= 0)) else "r"

    if any(k in name for k in ("calcaneus", "talus", "tarsal", "metatarsal", "cuboid", "navicular", "cuneiform", "of foot")):
        return f"bone_foot_{side}"
    if any(k in name for k in ("tibia", "fibula", "patella")):
        return f"bone_shin_{side}"
    if "femur" in name:
        return f"bone_thigh_{side}"
    if any(k in name for k in ("hip bone", "sacrum", "coccyx", "ilium", "ischium", "pubis", "pelvis")):
        return "bone_pelvis"
    if any(k in name for k in ("radius", "ulna", "carpal", "metacarpal", "scaphoid", "lunate", "triquetrum", "pisiform", "trapezium", "trapezoid", "capitate", "hamate", "of hand", "thumb", "finger", "pollicis")):
        return f"bone_forearm_hand_{side}"
    if "humerus" in name:
        return f"bone_upper_arm_{side}"
    if any(k in name for k in ("cervical", "atlas", "axis", "skull", "cranium", "frontal", "parietal", "occipital", "temporal", "sphenoid", "ethmoid", "maxilla", "mandible", "zygomatic", "nasal", "lacrimal", "vomer", "palatine", "hyoid", "tooth", "incisor", "canine", "premolar", "molar", "concha")):
        return "bone_skull_neck"
    if any(k in name for k in ("rib", "sternum", "manubrium", "xiphoid", "clavicle", "scapula", "thoracic", "lumbar", "costal", "vertebra")):
        return "bone_spine_ribcage"

    # Spatial fallback for phalanges / sesamoids / unnamed fragments
    if center.z < joint_z["ankle"]:
        return f"bone_foot_{side}"
    if center.z < joint_z["knee"]:
        return f"bone_shin_{side}"
    if center.z < joint_z["hip"] and abs(center.x) < 0.19:
        return f"bone_thigh_{side}"
    if abs(center.x) >= 0.195 and center.z < joint_z["elbow"]:
        return f"bone_forearm_hand_{side}"
    if abs(center.x) >= 0.165 and center.z >= joint_z["elbow"] and center.z < joint_z["neck"]:
        return f"bone_upper_arm_{side}"
    if center.z >= joint_z["neck"]:
        return "bone_skull_neck"
    if center.z < joint_z["spine"]:
        return "bone_pelvis"
    return "bone_spine_ribcage"


def assign_rigid_weight(mesh_obj, bone_name):
    vg = mesh_obj.vertex_groups.new(name=bone_name)
    all_indices = [v.index for v in mesh_obj.data.vertices]
    if all_indices:
        vg.add(all_indices, 1.0, "REPLACE")


def assign_muscle_weights(mesh_obj, muscle_id, side, joints):
    arm = "LeftArm" if side == "l" else "RightArm"
    fore = "LeftForeArm" if side == "l" else "RightForeArm"
    up_leg = "LeftUpLeg" if side == "l" else "RightUpLeg"
    leg = "LeftLeg" if side == "l" else "RightLeg"
    foot = "LeftFoot" if side == "l" else "RightFoot"
    s = 1.0 if side == "l" else -1.0

    sh = joints[arm]
    el = joints[fore]
    hp = joints[up_leg]
    kn = joints[leg]
    an = joints[foot]
    sp = joints["Spine"]
    nk = joints["Neck"]

    vgroups = {}

    def add_w(bone_name, idx, weight):
        if weight <= 1e-4:
            return
        vg = vgroups.get(bone_name)
        if vg is None:
            vg = mesh_obj.vertex_groups.new(name=bone_name)
            vgroups[bone_name] = vg
        vg.add([idx], weight, "REPLACE")

    for v in mesh_obj.data.vertices:
        p = v.co
        idx = v.index

        if muscle_id in ("pectoralis_major", "latissimus_dorsi", "teres_major"):
            # Medial torso origin -> Spine, lateral humeral insertion -> Arm
            lat_t = smoothstep(abs(sh.x) * 0.68, abs(sh.x) * 1.02, p.x * s)
            if muscle_id == "latissimus_dorsi":
                hip_t = 1.0 - smoothstep(sp.z - 0.04, sp.z + 0.14, p.z)
                w_arm = lat_t * 0.85
                w_hips = hip_t * (1.0 - w_arm) * 0.65
                w_spine = max(0.0, 1.0 - w_arm - w_hips)
                add_w("Spine", idx, w_spine)
                add_w("Hips", idx, w_hips)
                add_w(arm, idx, w_arm)
            else:
                add_w("Spine", idx, 1.0 - lat_t * 0.9)
                add_w(arm, idx, lat_t * 0.9)

        elif muscle_id in ("deltoid_anterior", "deltoid_lateral", "deltoid_posterior"):
            # Proximal clavicular/scapular cap blends Spine -> Arm
            arm_t = smoothstep(sh.z + 0.04, sh.z - 0.04, p.z) * 0.75 + 0.25
            add_w(arm, idx, arm_t)
            add_w("Spine", idx, 1.0 - arm_t)

        elif muscle_id == "rotator_cuff":
            # Mostly scapular (Spine) with gentle lateral humeral head blend
            arm_t = smoothstep(abs(sh.x) * 0.78, abs(sh.x) * 1.05, p.x * s) * 0.45
            add_w("Spine", idx, 1.0 - arm_t)
            add_w(arm, idx, arm_t)

        elif muscle_id in ("biceps_brachii", "brachialis", "triceps_brachii"):
            # Upper arm belly -> Arm, distal tendon near elbow -> ForeArm
            fore_t = smoothstep(el.z + 0.045, el.z - 0.035, p.z) * 0.85
            add_w(arm, idx, 1.0 - fore_t)
            add_w(fore, idx, fore_t)

        elif muscle_id in ("forearm_flexors", "forearm_extensors"):
            # Forearm -> ForeArm, proximal epicondyle origin -> small Arm blend
            arm_t = smoothstep(el.z - 0.02, el.z + 0.055, p.z) * 0.35
            add_w(fore, idx, 1.0 - arm_t)
            add_w(arm, idx, arm_t)

        elif muscle_id == "trapezius_upper":
            # Cervical neck top blends Neck <-> Spine
            nk_t = smoothstep(nk.z - 0.03, nk.z + 0.07, p.z) * 0.55
            add_w("Spine", idx, 1.0 - nk_t)
            add_w("Neck", idx, nk_t)

        elif muscle_id in ("trapezius_mid_lower", "serratus_anterior"):
            add_w("Spine", idx, 1.0)

        elif muscle_id in ("rectus_abdominis", "obliques", "transversus_abdominis", "erector_spinae"):
            # Lower attachment anchors on pelvis (Hips), upper body follows Spine
            sp_t = smoothstep(sp.z - 0.05, sp.z + 0.12, p.z)
            add_w("Spine", idx, sp_t)
            add_w("Hips", idx, 1.0 - sp_t)

        elif muscle_id in ("gluteus_maximus", "gluteus_medius"):
            # Iliac origin -> Hips, femoral insertion -> UpLeg
            leg_t = smoothstep(hp.z + 0.04, hp.z - 0.09, p.z) * 0.72
            add_w("Hips", idx, 1.0 - leg_t)
            add_w(up_leg, idx, leg_t)

        elif muscle_id in ("quadriceps", "hamstrings", "adductors"):
            # Thigh -> UpLeg with gentle pelvic origin & knee tendon blends
            hip_t = smoothstep(hp.z - 0.04, hp.z + 0.045, p.z) * 0.30
            knee_t = smoothstep(kn.z + 0.045, kn.z - 0.035, p.z) * 0.45
            w_upleg = max(0.1, 1.0 - hip_t - knee_t)
            total = w_upleg + hip_t + knee_t
            add_w(up_leg, idx, w_upleg / total)
            add_w("Hips", idx, hip_t / total)
            add_w(leg, idx, knee_t / total)

        elif muscle_id == "calves":
            # Shin -> Leg with distal Achilles blend into Foot
            foot_t = smoothstep(an.z + 0.05, an.z - 0.02, p.z) * 0.55
            add_w(leg, idx, 1.0 - foot_t)
            add_w(foot, idx, foot_t)

        else:
            add_w("Spine", idx, 1.0)


def main():
    args = parse_args()
    with open(args.mapping, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)

    excl_pats = [re.compile(p, re.I) for p in cfg.get("excludeNamePatterns", [])]
    muscle_rules = [(mid, [re.compile(p, re.I) for p in pats]) for mid, pats in cfg["muscles"].items()]
    side_rules = {s: [re.compile(p, re.I) for p in pats] for s, pats in cfg["sidePatterns"].items()}

    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Import Z-Anatomy Muscles FBX and bake parent Empty transforms BEFORE removing non-meshes
    print("[Z-Anatomy] Importing MuscularSystem100.fbx ...")
    bpy.ops.import_scene.fbx(filepath=args.muscles)
    raw_muscle_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    bake_world_into_vertices(raw_muscle_objs)
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # 2. Import Z-Anatomy Skeleton FBX and bake parent Empty transforms BEFORE removing non-meshes
    print("[Z-Anatomy] Importing SkeletalSystem100.fbx ...")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=args.skeleton)
    raw_bone_objs = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    bake_world_into_vertices(raw_bone_objs)
    for o in list(bpy.data.objects):
        if o not in before and o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # 3. Filter real bones (strip .i/.j/.el/.er/.ol/.or landmarks & muscle attachment decals)
    real_bones = []
    for o in raw_bone_objs:
        if re.search(r"\.(i|j|el|er|ol|or)$", o.name, re.I):
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            real_bones.append(o)
    print(f"[Z-Anatomy] Kept {len(real_bones)} real skeletal bone meshes")

    # 4. Measure reference landmarks BEFORE normalization
    feet_objs = [o for o in real_bones if any(k in o.name.lower() for k in ("calcaneus", "talus", "metatarsal"))]
    hip_objs = [o for o in real_bones if "hip bone" in o.name.lower()]
    feet_min, _ = world_bbox(feet_objs if feet_objs else real_bones)
    hip_min, hip_max = world_bbox(hip_objs if hip_objs else real_bones)
    hip_center = (hip_min + hip_max) * 0.5

    # Normalize uniformly so feet touch Z=0, hips center at X=0, Y=0, Z=0.96m
    scale_factor = 0.96 / max(0.1, hip_center.z - feet_min.z)
    offset = Vector((-hip_center.x, -hip_center.y, -feet_min.z))
    norm_matrix = Matrix.Scale(scale_factor, 4) @ Matrix.Translation(offset)
    print(f"[Z-Anatomy] Normalizing: feet_min_z={feet_min.z:.4f}, hip_z={hip_center.z:.4f}, scale={scale_factor:.4f}")

    all_meshes = raw_muscle_objs + real_bones
    transform_mesh_vertices(all_meshes, norm_matrix)

    # 5. Measure exact normalized joint positions from real skeletal landmarks
    def landmark_center(substr):
        matches = [o for o in real_bones if substr in o.name.lower()]
        if not matches:
            return None
        mn, mx = world_bbox(matches)
        return (mn + mx) * 0.5, mn, mx

    femur_l = landmark_center("femur.l")
    tibia_l = landmark_center("tibia.l")
    talus_l = landmark_center("talus.l")
    hum_l = landmark_center("humerus.l")
    rad_l = landmark_center("radius.l")
    pelv = landmark_center("hip bone")
    clav = landmark_center("clavicle")

    hip_z = femur_l[2].z - 0.03 if femur_l else 0.92
    hip_x = abs(femur_l[0].x) if femur_l else 0.095
    knee_z = tibia_l[2].z - 0.015 if tibia_l else 0.47
    knee_x = abs(tibia_l[0].x) if tibia_l else 0.085
    ankle_z = talus_l[0].z if talus_l else 0.075
    ankle_x = abs(talus_l[0].x) if talus_l else 0.080
    shoulder_z = hum_l[2].z - 0.03 if hum_l else 1.46
    shoulder_x = abs(hum_l[0].x) - 0.015 if hum_l else 0.195
    elbow_z = rad_l[2].z - 0.01 if rad_l else 1.15
    elbow_x = abs(rad_l[0].x) - 0.015 if rad_l else 0.255
    spine_z = pelv[2].z if pelv else 1.04
    neck_z = clav[2].z + 0.03 if clav else 1.54

    joints = {
        "RigRoot": Vector((0.0, 0.0, 0.0)),
        "Hips": Vector((0.0, 0.0, 0.96)),
        "Spine": Vector((0.0, 0.0, spine_z)),
        "Neck": Vector((0.0, 0.0, neck_z)),
        "LeftArm": Vector((shoulder_x, 0.01, shoulder_z)),
        "LeftForeArm": Vector((elbow_x, 0.01, elbow_z)),
        "RightArm": Vector((-shoulder_x, 0.01, shoulder_z)),
        "RightForeArm": Vector((-elbow_x, 0.01, elbow_z)),
        "LeftUpLeg": Vector((hip_x, 0.0, hip_z)),
        "LeftLeg": Vector((knee_x, 0.0, knee_z)),
        "LeftFoot": Vector((ankle_x, 0.02, ankle_z)),
        "RightUpLeg": Vector((-hip_x, 0.0, hip_z)),
        "RightLeg": Vector((-knee_x, 0.0, knee_z)),
        "RightFoot": Vector((-ankle_x, 0.02, ankle_z)),
    }
    print("[Z-Anatomy] Measured anatomical joints:")
    for k, v in joints.items():
        print(f"  {k}: ({v.x:.3f}, {v.y:.3f}, {v.z:.3f})")

    # 6. Group & Join 25 Canonical Muscle Groups (50 _l/_r meshes)
    grouped_muscles = defaultdict(list)
    drop_muscles = []
    for o in raw_muscle_objs:
        if any(e.search(o.name) for e in excl_pats):
            drop_muscles.append(o)
            continue
        matched_id = None
        for mid, pats in muscle_rules:
            if any(p.search(o.name) for p in pats):
                matched_id = mid
                break
        if not matched_id:
            drop_muscles.append(o)
            continue
        side = None
        for s in ("l", "r"):
            if any(sp.search(o.name) for sp in side_rules[s]):
                side = s
                break
        if not side:
            side = "l" if obj_world_center(o).x >= 0 else "r"
        grouped_muscles[f"{matched_id}_{side}"].append(o)

    for o in drop_muscles:
        bpy.data.objects.remove(o, do_unlink=True)

    missing = [f"{m}_{s}" for m in cfg["muscles"] for s in ("l", "r") if f"{m}_{s}" not in grouped_muscles]
    if missing:
        raise RuntimeError(f"Missing canonical Z-Anatomy muscles: {missing}")

    muscle_meshes = []
    for target_name, objs in sorted(grouped_muscles.items()):
        muscle_meshes.append(join_objects(objs, target_name))
    print(f"[Z-Anatomy] Merged into {len(muscle_meshes)} canonical muscle meshes (25 pairs)")

    # 7. Group & Join Real Skeletal Bones into 13 Rigid Segment Meshes
    joint_z = {"ankle": ankle_z, "knee": knee_z, "hip": hip_z, "spine": spine_z, "elbow": elbow_z, "neck": neck_z}
    grouped_bones = defaultdict(list)
    for o in real_bones:
        seg = classify_bone_segment(o, joint_z)
        grouped_bones[seg].append(o)

    bone_meshes = []
    for seg_name, objs in sorted(grouped_bones.items()):
        bone_meshes.append(join_objects(objs, seg_name))
    print(f"[Z-Anatomy] Merged skeleton into {len(bone_meshes)} rigid bone segments")

    # 8. Decimate both groups cleanly for crisp mobile 60 FPS WebGL
    decimate_group(muscle_meshes, args.target_muscle_tris)
    decimate_group(bone_meshes, args.target_bone_tris)

    # 9. Build 14-bone Identity-Rest Humanoid Armature
    # Every EditBone points straight +Z (roll=0) so glTF Y-up rest rotation is exact identity [0,0,0,1]!
    arm_data = bpy.data.armatures.new("MuscleLensArmature")
    arm_obj = bpy.data.objects.new("MuscleLensArmature", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    parent_map = {
        "RigRoot": None,
        "Hips": "RigRoot",
        "Spine": "Hips",
        "Neck": "Spine",
        "LeftArm": "Spine",
        "LeftForeArm": "LeftArm",
        "RightArm": "Spine",
        "RightForeArm": "RightArm",
        "LeftUpLeg": "Hips",
        "LeftLeg": "LeftUpLeg",
        "LeftFoot": "LeftLeg",
        "RightUpLeg": "Hips",
        "RightLeg": "RightUpLeg",
        "RightFoot": "RightLeg",
    }

    ebones = {}
    for bname, parent_name in parent_map.items():
        eb = arm_data.edit_bones.new(bname)
        eb.head = joints[bname]
        eb.tail = joints[bname] + Vector((0.0, 0.0, 0.08))
        eb.roll = 0.0
        eb.use_connect = False
        if parent_name:
            eb.parent = ebones[parent_name]
        ebones[bname] = eb

    bpy.ops.object.mode_set(mode="OBJECT")

    # 10. Bind all 50 muscles (smooth anatomical weights) & 13 bone segments (rigid 1.0 weights)
    bone_segment_to_rig = {
        "bone_pelvis": "Hips",
        "bone_spine_ribcage": "Spine",
        "bone_skull_neck": "Neck",
        "bone_upper_arm_l": "LeftArm",
        "bone_upper_arm_r": "RightArm",
        "bone_forearm_hand_l": "LeftForeArm",
        "bone_forearm_hand_r": "RightForeArm",
        "bone_thigh_l": "LeftUpLeg",
        "bone_thigh_r": "RightUpLeg",
        "bone_shin_l": "LeftLeg",
        "bone_shin_r": "RightLeg",
        "bone_foot_l": "LeftFoot",
        "bone_foot_r": "RightFoot",
    }

    for bm in bone_meshes:
        rig_bone = bone_segment_to_rig.get(bm.name, "Spine")
        assign_rigid_weight(bm, rig_bone)
        mod = bm.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm_obj
        bm.parent = arm_obj

    for mm in muscle_meshes:
        side = mm.name[-1]
        mid = mm.name[:-2]
        assign_muscle_weights(mm, mid, side, joints)
        mod = mm.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm_obj
        mm.parent = arm_obj

    bpy.ops.outliner.orphans_purge(do_recursive=True)

    # 11. Export standard GLB (zero Web Worker required, works in strict CSP preview!)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        export_yup=True,
        export_animations=False,
        export_skins=True,
        export_all_influences=False,
        export_materials="NONE",
        export_normals=True,
        export_texcoords=False,
        export_draco_mesh_compression_enable=False,
    )
    size_mb = os.path.getsize(args.output) / (1024 * 1024)
    print(f"[Z-Anatomy] Exported standard GLB: {args.output} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
