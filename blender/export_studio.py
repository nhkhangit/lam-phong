"""Export a Lâm Phong – Bạch Vũ .blend to the two studio packs used by the web editor.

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

RIG = bpy.data.objects["Lâm Phong | Rig"]
PANEL = bpy.data.objects["Chỉnh mặt | Lâm Phong"]
SKIN = bpy.data.objects["Cơ thể • Lâm Phong"]
CATALOG = json.loads(bpy.data.texts["Lâm Phong • Thông số"].as_string())
ACTIONS = [bpy.data.actions[name] for name in CATALOG["actions"]]
GROUPS = {"rig": "01 •", "body": "02 •", "cloth": "03 •", "armor": "04 •", "weapon": "05 •", "halo": "08 •"}
COL = {
    key: next(c for c in bpy.data.collections if c.name.startswith(prefix)) for key, prefix in GROUPS.items()
}


def set_reference_pose(rest):
    RIG.animation_data.action = ACTIONS[-1]
    RIG.animation_data.action_slot = ACTIONS[-1].slots[0]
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
                    image = "Da • Bạch Vũ" if key == "skin" else "Mống mắt • Bạch Vũ"
                    packed = bpy.data.images[image].packed_file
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

    def mesh(self, obj, depsgraph, bone_order):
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
        info = {"name": obj.name, "group": obj["group"], "segments": segments}
        textured = any("map" in self.header["materials"][key] for key in material_names)
        source = None
        if textured or obj.name.startswith(("Tóc", "Chân tóc")):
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
            self.header["clips"].append({"name": act.name, "frames": count, "values": self.buffer(tracks)})
        slots.action = orig
        slots.action_slot = orig.slots[0]
        scene.frame_set(frame)

    def save(self, folder):
        # The header addresses both buffers. Cut on the first equipment array,
        # never within an attribute. The web loader reads either buffer in place.
        metadata = json.dumps(self.header, ensure_ascii=False, separators=(",", ":")).encode()
        metadata += b" " * (-len(metadata) % 4)
        first_gear = next(obj for obj in self.header["objects"] if obj["group"] != "body")
        boundary = first_gear["position"][0]
        prefix = struct.pack("<I", len(metadata)) + metadata
        folder.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=folder) as tmp:
            body = Path(tmp) / "studio-body.bin"
            gear = Path(tmp) / "studio-gear.bin"
            body.write_bytes(gzip.compress(prefix + self.data[:boundary], compresslevel=6, mtime=0))
            gear.write_bytes(gzip.compress(self.data[boundary:], compresslevel=6, mtime=0))
            for file in (body, gear):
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
                track = json.loads(control.data_path)[0]
                if control.id != RIG or track not in ANIMATED:
                    raise ValueError((obj.name, key.name, track))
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

    pack.header["face"] = {k: CATALOG[k] for k in ("fields", "version", "controller", "presets")}
    for field in CATALOG["fields"]:
        if "choices" not in field:
            PANEL[field["name"]] = 0.0
    PANEL.update_tag()
    rig.animation_data.action = None
    for key in ANIMATED:
        rig[key] = 0.0
    for key in [
        "Mang kiếm",
        "Pháp luân",
        "Tà áo",
        "Hộ tâm",
        "Găng tay",
        "Dây chu sa",
        "Phát quan",
        "Ngọc bội",
        "Giáp vai trái",
        "Giáp vai phải",
        "Giáp tay trái",
        "Giáp tay phải",
    ]:
        rig[key] = True
    rig["Võ phục"] = False
    rig["Huyền kim"] = False
    rig.update_tag()
    bpy.context.view_layer.update()
    meshes = [o for o in scene.objects if o.type == "MESH" and o.get("group") and "Võ phục" not in o.name]
    for ob in meshes:
        ob.hide_viewport = False
    bpy.context.view_layer.update()
    print("Meshes", len(meshes), "groups", set(o.get("group") for o in meshes), flush=True)
    for ob in meshes:
        print("Reading", ob.name, flush=True)
        pack.mesh(ob, bpy.context.evaluated_depsgraph_get(), index)
    thin = bpy.data.scenes.new("Chuyển động")
    thin.collection.children.link(COL["rig"])
    bpy.context.window.scene = thin
    set_reference_pose(False)
    pack.motion(rig, bones)
    for action, clip in zip(ACTIONS, pack.header["clips"], strict=True):
        curves = action.layers[0].strips[0].channelbag(action.slots[0]).fcurves
        clip["tracks"] = {}
        for name in ANIMATED:
            fc = curves.find('["' + name + '"]')
            values = np.array([fc.evaluate(f) for f in range(1, 1 + clip["frames"])], dtype="<f4")
            clip["tracks"][name] = pack.buffer(values)
    pack.save(destination)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run this exporter with blender --background")
    options = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    output = Path(options[0]).resolve() if options else Path(__file__).resolve().parents[1] / "web" / "data"
    run(output)
