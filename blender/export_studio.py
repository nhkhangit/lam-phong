"""Export a character .blend to the studio packs used by the web editor.

Run in a background Blender process. Changes to the scene are never saved to the .blend.
"""

import gzip
import json
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
import numpy as np

CATALOG = json.loads(next(t for t in bpy.data.texts if t.name.endswith(" • Thông số")).as_string())
CHARACTER = CATALOG.get("character", "Lâm Phong")
RIG = bpy.data.objects[CATALOG.get("rig", CHARACTER + " | Rig")]
PANEL = bpy.data.objects[CATALOG["controller"]]
SKIN = bpy.data.objects["Cơ thể • " + CHARACTER]
ACTIONS = [bpy.data.actions[name] for name in CATALOG["actions"]]
GROUPS = {"rig": "01 •", "body": "02 •", "cloth": "03 •", "armor": "04 •", "weapon": "05 •", "halo": "08 •"}
COL = {
    key: next(c for c in bpy.data.collections if c.name.startswith(prefix)) for key, prefix in GROUPS.items()
}


def set_reference_pose(rest):
    reference = next(a for a in ACTIONS if a.name.endswith("• Tỉ lệ"))
    RIG.animation_data.action = reference
    RIG.animation_data.action_slot = reference.slots[0]
    RIG.data.pose_position = "REST" if rest else "POSE"
    RIG.update_tag()
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()


def sample_target(obj, control, label, value, source):
    """Evaluate one driver before gathering its UV-split vertices."""
    original = control[label]
    try:
        control[label] = value
        control.update_tag()
        bpy.context.view_layer.update()
        mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        points = np.empty((len(mesh.vertices), 3), "f")
        normals = np.empty_like(points)
        mesh.vertices.foreach_get("co", points.ravel())
        mesh.vertices.foreach_get("normal", normals.ravel())
        if source is not None:
            return points[source], normals[source]
        return points, normals
    finally:
        control[label] = original
        control.update_tag()
        bpy.context.view_layer.update()


class Bundle:
    def __init__(self):
        self.data = bytearray()
        self.header = {"format": 1, "fps": 30, "objects": [], "materials": {}, "bones": [], "clips": []}

    def buffer(self, array):
        if isinstance(array, bytes):
            payload = array
            kind = "B"
        else:
            array = np.ascontiguousarray(array)
            payload = memoryview(array).cast("B")
            kind = array.dtype.char
        self.data += bytes(-len(self.data) % 4)
        info = [len(self.data), len(payload), kind]
        self.data.extend(payload)
        return info

    def material(self, m):
        key = m["slug"]
        if key not in self.header["materials"]:
            spec = {
                "color": m["color"],
                "roughness": m.roughness,
                "metalness": m.metallic,
                "alpha": bool(m["cutout"]),
            }
            if "nightColor" in m:
                spec["nightColor"] = m["nightColor"]
            if "lumens" in m:
                spec["emission"] = m["lumens"]
            if m["file"]:
                if key in ("skin", "eye"):
                    packed = m.node_tree.nodes["Màu xem nhanh"].image.packed_file
                    spec["alpha"] = False
                    spec["color"] = "ffffff"
                else:
                    packed = next(
                        n.image.packed_file
                        for n in m.node_tree.nodes
                        if n.type == "TEX_IMAGE" and n.name != "Màu xem nhanh"
                    )
                spec["map"] = self.buffer(packed.data)
            self.header["materials"][key] = spec
        return key

    def mesh(self, obj, depsgraph, bone_order, visibility):
        target = obj.evaluated_get(depsgraph)
        mesh = target.data
        mesh.calc_loop_triangles()
        count = len(mesh.vertices)
        tri_count = len(mesh.loop_triangles)

        def get(items, key, n, dtype="f"):
            out = np.empty(n * len(items), dtype=dtype)
            items.foreach_get(key, out)
            return out.reshape(-1, n)

        positions = get(mesh.vertices, "co", 3)
        normal = get(mesh.vertices, "normal", 3)
        verts = get(mesh.loop_triangles, "vertices", 3, "i")
        slots = get(mesh.loop_triangles, "material_index", 1, "i").ravel()
        material_names = [self.material(m) for m in mesh.materials]
        sort = np.argsort(slots, kind="stable")
        verts = verts[sort]
        segments = []
        for idx, key in enumerate(material_names):
            size = int(np.count_nonzero(slots == idx) * 3)
            if size:
                segments.append([key, size])
        joints = np.zeros((count, 4), np.uint8)
        weights = np.zeros((count, 4), np.float32)
        group_ids = {g.index: bone_order[g.name] for g in obj.vertex_groups if g.name in bone_order}
        for vertex in mesh.vertices:
            w = sorted(
                [
                    (g.weight, group_ids[g.group])
                    for g in vertex.groups
                    if g.weight > 0.00001 and g.group in group_ids
                ],
                reverse=True,
            )[:4]
            if not w:
                raise ValueError((obj.name, vertex.index))
            for j, (val, joint) in enumerate(w):
                weights[vertex.index, j] = val
                joints[vertex.index, j] = joint
        weights /= weights.sum(axis=1, keepdims=True)
        info = {"name": obj.name, "group": obj["group"], "segments": segments, **visibility}
        textured = any("map" in self.header["materials"][key] for key in material_names)
        source = None
        if textured or (mesh.uv_layers.active and obj.name.startswith(("Tóc", "Chân tóc", "Búi tóc"))):
            loops = get(mesh.loop_triangles, "loops", 3, "i")[sort]
            uv = get(mesh.uv_layers.active.data, "uv", 2)[loops.ravel()]
            pairs = np.empty((len(uv), 3), dtype="i")
            pairs[:, 0] = verts.ravel()
            pairs[:, 1:] = np.rint(uv * 100000)
            unique, chosen, verts = np.unique(pairs, axis=0, return_index=True, return_inverse=True)
            source = unique[:, 0]
            info["uv"] = self.buffer(uv[chosen].astype("<f4"))
            positions = positions[source]
            normal = normal[source]
            joints = joints[source]
            weights = weights[source]
        info["position"] = self.buffer(positions.astype("<f4"))
        info["normal"] = self.buffer(np.rint(np.clip(normal, -1, 1) * 32767).astype("<i2"))
        info["indices"] = self.buffer(verts.astype("<u2" if len(positions) < 65536 else "<u4"))
        wq = np.rint(weights * 65535).astype(np.int32)
        wq[np.arange(len(wq)), weights.argmax(axis=1)] += 65535 - wq.sum(axis=1)
        info["weights"] = self.buffer(wq.astype("<u2"))
        info["joints"] = self.buffer(joints)
        if obj.data.shape_keys:
            self.add_shapes(info, obj, positions, normal, source)
        self.header["objects"].append(info)
        print("Pack", obj.name, len(positions), tri_count, flush=True)

    def motion(self, rig, bones):
        scene = bpy.context.scene
        slots = rig.animation_data
        orig = slots.action
        frame = scene.frame_current
        first = scene.frame_start
        for act in ACTIONS:
            slots.action = act
            slots.action_slot = act.slots[0]
            last = int(act.frame_end)
            count = last - first + 1
            tracks = np.empty((count, len(bones), 7), dtype="<f4")
            for i, f in enumerate(range(first, last + 1)):
                scene.frame_set(f)
                for j, b in enumerate(bones):
                    m = b.parent.matrix.inverted() @ b.matrix if b.parent else b.matrix
                    q = m.to_quaternion()
                    tracks[i, j, :3] = m.translation
                    tracks[i, j, 3:] = [q.x, q.y, q.z, q.w]
            print("Pack", act.name, count, "frames", flush=True)
            clip = {"name": act.name, "frames": count, "values": self.buffer(tracks)}
            curves = act.layers[0].strips[0].channelbag(act.slots[0]).fcurves
            samples = range(first, last + 1)
            clip["tracks"] = {}
            for name in ANIMATED:
                fc = curves.find('["' + name + '"]')
                values = np.array([fc.evaluate(f) for f in samples], dtype="<f4")
                clip["tracks"][name] = self.buffer(values)
            index = len(self.header["clips"])
            if index < 3:
                clock = curves.find('["Nhịp chiêu"]', index=index)
                clip["phase"] = [round(clock.evaluate(f), 5) for f in samples]
            if act.name.endswith("• Nhất Chỉ Phá Không"):
                clip["cast"] = True
            self.header["clips"].append(clip)
        slots.action = orig
        slots.action_slot = orig.slots[0]
        scene.frame_set(frame)

    def save(self, folder):
        # All packs share the same address space. Split only at attribute
        # boundaries so the browser can keep each decompressed buffer in place.
        objects = self.header["objects"]
        first_hair = next(obj for obj in objects if obj["name"].startswith("Tóc"))
        first_gear = next(obj for obj in objects if obj["group"] != "body")
        hair_start = first_hair.get("uv", first_hair["position"])[0]
        gear_start = first_gear.get("uv", first_gear["position"])[0]
        if not 0 < hair_start < gear_start < len(self.data):
            raise ValueError("Expected body, hair and equipment in that order")
        metadata = json.dumps(self.header, ensure_ascii=False, separators=(",", ":")).encode()
        metadata += b" " * (-len(metadata) % 4)
        prefix = struct.pack("<I", len(metadata)) + metadata
        folder.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=folder) as tmp:
            files = []
            for name, payload in (
                ("body", prefix + self.data[:hair_start]),
                ("hair", memoryview(self.data)[hair_start:gear_start]),
                ("gear", memoryview(self.data)[gear_start:]),
            ):
                file = Path(tmp) / f"studio-{name}.bin"
                file.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
                files.append(file)
            for file in files:
                print("Packed", file.name, file.stat().st_size, "bytes", flush=True)
                file.replace(folder / file.name)

    def add_shapes(self, info, obj, positions, normal, source):
        keys = obj.data.shape_keys
        fields = {f["name"]: f["id"] for f in self.header["face"]["fields"]}
        info["morphs"] = {}
        motions = []

        for key in keys.key_blocks[1:]:
            shape = fields.get(key.name)
            if shape:
                xyz, normals = sample_target(obj, PANEL, key.name, 100.0, source)
            else:
                driver = keys.animation_data.drivers.find(key.path_from_id("value")).driver
                control = driver.variables[0].targets[0]
                # The embroidered lotus inherits its deformation from the robe's shape key.
                if isinstance(control.id, bpy.types.Key):
                    parent = control.id.animation_data.drivers.find(control.data_path)
                    control = parent.driver.variables[0].targets[0]
                if control.id != RIG:
                    raise ValueError((obj.name, key.name, control.data_path))
                track = json.loads(control.data_path)[0]
                if track not in ANIMATED:
                    raise ValueError((obj.name, key.name, track))
                # Evaluating one rig property already includes all keys driven by it.
                if any(name == track for name, *_ in motions):
                    continue
                xyz, normals = sample_target(obj, RIG, track, 1.0, source)
            delta = xyz - positions
            turn = normals - normal
            used = np.flatnonzero((np.abs(delta).max(axis=1) > 1e-6) | (np.abs(turn).max(axis=1) > 0.0006))
            if not len(used):
                continue
            # Facial sliders use fixed micrometre deltas. Hair and silk can move
            # much farther, so their tracks store a separate quantization scale.
            span = float(np.abs(delta).max())
            if shape and span >= 0.03276:
                raise ValueError((obj.name, key.name, "facial displacement out of range", span))
            scale = min(1e6, 32760 / max(span, 1e-8))
            values = np.hstack((delta[used] * scale, turn[used] * 16000))
            indices = used.astype("<u2" if len(xyz) < 65536 else "<u4")
            deltas = np.rint(values).astype("<i2")
            if shape:
                info["morphs"][shape] = dict(index=self.buffer(indices), delta=self.buffer(deltas))
            else:
                motions.append((track, scale, indices, deltas))

        if obj == SKIN:
            skin = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            channel = np.empty(len(skin.vertices), "f")
            for name, attribute in [("gloss", "Độ bóng • Gương mặt"), ("crease", "Bóng tiếp xúc • Khe môi")]:
                skin.attributes[attribute].data.foreach_get("value", channel)
                info[name] = self.buffer(np.rint(channel[source].clip(0, 1) * 255).astype("B"))

        for track, scale, indices, deltas in motions:
            info.setdefault("motions", []).append(
                dict(track=track, scale=scale, indices=self.buffer(indices), deltas=self.buffer(deltas))
            )


ANIMATED = (
    "Nét mặt",
    "Gió nhẹ",
    "Ngự phong",
    "Làn gió",
    "Lướt phải",
    "Lướt trái",
    "Đá cao",
    "Võ thế",
    "Gió sau",
    "Lụa trong",
    "Dải mây",
)
if "Kiếm chỉ" in RIG:
    ANIMATED += ("Kiếm chỉ", "Tơ mai", "Gió tây", "Gió về", "Đuôi ngọc")


# Sample the same visibility switches as the Blender sidebar. Some ornaments
# follow two switches, e.g. a wrist braid also needs the appropriate bracer.
SWITCHES = {
    "Phát quan": "crown",
    "Hoa tai": "earrings",
    "Găng tay": "gloves",
    "Dây chu sa": "braid",
    "Tà áo": "robe",
    "Ngọc bội": "pendant",
    "Hộ tâm": "breast",
    "Giáp vai trái": "shoulders.L",
    "Giáp vai phải": "shoulders.R",
    "Giáp tay trái": "bracers.L",
    "Giáp tay phải": "bracers.R",
    "Mang kiếm": "weapon",
    "Pháp luân": "halo",
}


def equipment(scene):
    candidates = [o for o in scene.objects if o.type == "MESH" and o.get("group")]
    switches = [key for key in SWITCHES if key in RIG]
    for key in switches:
        RIG[key] = True
    RIG["Võ phục"] = False
    RIG["Huyền kim"] = False
    RIG["Nhịp chiêu"] = [0.0] * 3

    def visible():
        RIG.update_tag()
        bpy.context.view_layer.update()
        return {ob for ob in candidates if not ob.hide_render}

    variants = []
    for cast in range(2 if "Kiếm chỉ" in RIG else 1):
        if "Kiếm chỉ" in RIG:
            RIG["Kiếm chỉ"] = float(cast)
        active = visible()
        slots = {ob: [] for ob in active}
        for key in switches:
            RIG[key] = False
            for ob in active - visible():
                slots[ob].append(SWITCHES[key])
            RIG[key] = True
        variants.append(slots)
    if "Kiếm chỉ" in RIG:
        RIG["Kiếm chỉ"] = 0.0
    meshes = {}
    for obj in candidates:
        states = [i for i, slots in enumerate(variants) if obj in slots]
        if not states:
            continue
        flags = {"slots": variants[states[0]][obj]}
        if len(states) < len(variants):
            flags["cast"] = bool(states[0])
        meshes[obj] = flags
        obj.driver_remove("hide_viewport")
        obj.hide_viewport = False
    RIG.update_tag()
    bpy.context.view_layer.update()
    return meshes


def run(destination):
    rig = RIG
    scene = bpy.data.scenes.new("Xuất bản tương tác")
    for label in ("rig", "body", "cloth", "armor", "weapon", "halo"):
        scene.collection.children.link(COL[label])
    bpy.context.window.scene = scene
    set_reference_pose(True)
    bones = list(rig.pose.bones)
    index = {b.name: i for i, b in enumerate(bones)}
    pack = Bundle()
    for b in bones:
        base = b.bone.matrix_local
        local = b.parent.bone.matrix_local.inverted() @ base if b.parent else base
        q = local.to_quaternion()
        pack.header["bones"].append(
            {
                "name": b.name,
                "parent": index[b.parent.name] if b.parent else -1,
                "p": list(local.translation),
                "q": [q.x, q.y, q.z, q.w],
                "length": b.bone.length,
            }
        )

    pack.header["character"] = CHARACTER
    pack.header["outfit"] = CATALOG.get("outfitName", "Bạch Vũ")
    pack.header["scale"] = float(rig.scale.x)
    pack.header["measurements"] = CATALOG.get("measurements", {})
    pack.header["face"] = {k: CATALOG[k] for k in ("fields", "version", "controller", "presets")}
    for field in CATALOG["fields"]:
        if "choices" not in field:
            PANEL[field["name"]] = 0.0
    PANEL.update_tag()
    rig.animation_data.action = None
    for key in ANIMATED:
        rig[key] = 0.0
    meshes = equipment(scene)
    print("Meshes", len(meshes), "groups", set(o.get("group") for o in meshes), flush=True)
    for ob, visibility in meshes.items():
        print("Reading", ob.name, visibility, flush=True)
        pack.mesh(ob, bpy.context.evaluated_depsgraph_get(), index, visibility)
    thin = bpy.data.scenes.new("Chuyển động")
    thin.collection.children.link(COL["rig"])
    bpy.context.window.scene = thin
    set_reference_pose(False)
    pack.motion(rig, bones)
    pack.save(destination)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run this exporter with blender --background")
    options = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    output = Path(options[0]).resolve() if options else Path(__file__).resolve().parents[1] / "web" / "data"
    run(output)
