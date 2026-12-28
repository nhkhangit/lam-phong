"""Bake the animated light, opacity and silk of Nhất Chỉ for the web viewer."""

import gzip
import json
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_studio import ACTIONS, COL, RIG, Bundle


def encode(bundle, obj, curves):
    """Each absolute key contains the surface and a final isolated light anchor."""
    mesh = obj.data
    count = len(mesh.vertices) - 1
    keys = mesh.shape_keys.key_blocks
    positions = np.empty((len(keys), count + 1, 3), dtype="<f4")
    for i, key in enumerate(keys):
        key.data.foreach_get("co", positions[i].ravel())
    points = positions[:, :-1]
    colors = np.empty((count + 1, 4), dtype="<f4")
    mesh.color_attributes.active_color.data.foreach_get("color", colors.ravel())
    indices = np.empty(len(mesh.loops), dtype="<i4")
    mesh.loops.foreach_get("vertex_index", indices)
    if len(keys) != len(curves) or len(indices) != 3 * len(mesh.polygons) or indices.max() >= count:
        raise ValueError(f"Unexpected shape layout for {obj.name}")
    low = points.min(axis=(0, 1))
    step = (points.max(axis=(0, 1)) - low).clip(1e-6) / 65535
    quantized = np.rint((points - low) / step).clip(0, 65535).astype("<u2")
    if curves[:, 0].max() <= 0:
        raise ValueError(f"Disabled effect {obj.name}")
    return {
        "name": obj.name,
        "clip": obj["Bài"],
        "count": count,
        "times": [1, 1, len(keys), len(keys)],
        "lo": low.tolist(),
        "step": step.tolist(),
        "points": bundle.buffer(quantized),
        "colors": bundle.buffer(colors[:-1]),
        "indices": bundle.buffer(indices.astype("<u2" if count < 65536 else "<u4")),
        "solid": 0,
        "opacity": bundle.buffer(curves[:, 0]),
        "light": bundle.buffer(positions[:, -1]) if curves[:, 1].any() else None,
        "power": bundle.buffer(curves[:, 1]) if curves[:, 1].any() else None,
    }


def run(destination):
    action = next(a for a in ACTIONS if a.name.endswith("• Nhất Chỉ Phá Không"))
    collection = next(c for c in bpy.data.collections if c.name.startswith("09 •"))
    scene = bpy.data.scenes.new("Phá Không • Xuất hiệu ứng")
    scene.collection.children.link(COL["rig"])
    scene.collection.children.link(collection)
    bpy.context.window.scene = scene
    RIG.animation_data.action = action
    RIG.animation_data.action_slot = action.slots[0]
    RIG["Hiện phép"] = True
    RIG.update_tag()
    objects = [o for o in collection.objects if o.type == "MESH"]
    lamps = {o.parent: o.data for o in collection.objects if o.type == "LIGHT"}
    count = int(action.frame_end)
    samples = {obj: np.zeros((count, 2), dtype="<f4") for obj in objects}
    for f in range(count):
        scene.frame_set(f + 1)
        for obj in objects:
            samples[obj][f, 0] = obj.color[3]
            if obj in lamps:
                samples[obj][f, 1] = lamps[obj].energy / 28.0
    pack = Bundle()
    effects = [encode(pack, obj, samples[obj]) for obj in objects]
    if len(effects) != 6 or sum(bool(e["power"]) for e in effects) != 2:
        raise ValueError("Incomplete effect rig")
    header = json.dumps(
        {"format": 1, "fps": 30, "effects": effects}, ensure_ascii=False, separators=(",", ":")
    ).encode()
    header += b" " * (-len(header) % 4)
    payload = struct.pack("<I", len(header)) + header + pack.data
    destination.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination) as tmp:
        path = Path(tmp) / "nhat-chi.bin"
        path.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
        print("Packed", path.name, path.stat().st_size, "bytes", flush=True)
        path.replace(destination / path.name)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run this exporter with blender --background")
    options = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    output = Path(options[0]).resolve() if options else Path(__file__).resolve().parents[1] / "web" / "data"
    run(output)
