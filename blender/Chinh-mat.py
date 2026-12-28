"""Nhấn Alt P trong Text Editor để thêm bảng của nhân vật vào thanh bên (N)."""
import bpy
import json
import math
from pathlib import Path
from bpy.props import EnumProperty, IntProperty, StringProperty
from bpy_extras.io_utils import ImportHelper, ExportHelper

# Bảng tên và khoảng giá trị được đóng gói cùng nhân vật.
DATA = json.loads(next(t for t in bpy.data.texts if t.name.endswith(" • Thông số")).as_string())
CHARACTER = DATA.get("character", "Lâm Phong")
SCHEMA = {f["id"]: f for f in DATA["fields"]}
RIG = DATA.get("rig", CHARACTER + " | Rig")
TABS = list(dict.fromkeys(f["section"] for f in DATA["fields"]))

def controller():
    return bpy.data.objects[DATA["controller"]]

def channel(name):
    return '["' + bpy.utils.escape_identifier(name) + '"]'

def read_face():
    panel = controller()
    return {"version": DATA["version"], "values": {
        key: panel[field["name"]] for key, field in SCHEMA.items()
    }}

def apply_face(record):
    if not isinstance(record, dict) or record.get("version") != DATA["version"]:
        raise ValueError("Phiên bản mẫu mặt không phù hợp.")
    values = record.get("values")
    if not isinstance(values, dict) or not set(values).issubset(SCHEMA):
        raise ValueError("Dữ liệu gương mặt không hợp lệ.")
    panel = controller()
    pending = {}
    for key, field in SCHEMA.items():
        value = values.get(key, 0)
        if type(value) not in (int, float) or not (field["min"] <= value <= field["max"]):
            raise ValueError("Ngoài phạm vi · " + field["label"])
        if "choices" in field and not float(value).is_integer():
            raise ValueError("Mã màu không hợp lệ.")
        pending[field["name"]] = int(value) if "choices" in field else float(value)
    backup = {p: panel[p] for p in pending}
    try:
        for name, value in pending.items():
            panel[name] = value
    except Exception:
        for name, value in backup.items():
            panel[name] = value
        raise
    finally:
        panel.update_tag()
        bpy.context.view_layer.update()

class LAMPHONG_OT_apply_preset(bpy.types.Operator):
    bl_idname = "lamphong.apply_preset"
    bl_label = "Áp dụng mẫu mặt"
    bl_options = {'REGISTER', 'UNDO'}
    number: IntProperty(name="Mẫu", min=0, max=len(DATA["presets"])-1)
    def execute(self, context):
        row = DATA["presets"][self.number]
        apply_face({"version":DATA["version"], "values":row["values"]})
        self.report({'INFO'}, row["label"])
        return {'FINISHED'}

class LAMPHONG_OT_load_json(bpy.types.Operator, ImportHelper):
    bl_idname = "lamphong.load_json"
    bl_label = "Nhập mẫu JSON"
    bl_options = {'UNDO'}
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})
    def execute(self, context):
        try:
            path = Path(self.filepath)
            if path.stat().st_size > 65536:
                raise ValueError("Tệp vượt quá 64 KB.")
            apply_face(json.loads(path.read_text(encoding="utf-8-sig")))
        except (OSError, ValueError, TypeError, RecursionError) as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}
        self.report({'INFO'}, "Đã nhập mẫu mặt")
        return {'FINISHED'}

class LAMPHONG_OT_save_json(bpy.types.Operator, ExportHelper):
    bl_idname = "lamphong.save_json"
    bl_label = "Xuất mẫu JSON"
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})
    def execute(self, context):
        try:
            path = Path(self.filepath)
            path.write_text(json.dumps(read_face(), ensure_ascii=False, indent=2), encoding="utf8")
        except (OSError, ValueError) as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}
        self.report({'INFO'}, "Đã xuất mẫu mặt")
        return {'FINISHED'}

class LAMPHONG_OT_set_action(bpy.types.Operator):
    bl_idname = "lamphong.set_action"
    bl_label = "Chuyển tư thế"
    bl_options = {'UNDO'}
    number: IntProperty(min=0, max=len(DATA["actions"]) - 1)
    def execute(self, context):
        rig = bpy.data.objects[RIG]
        clip = bpy.data.actions.get(DATA["actions"][self.number])
        if clip is None:
            self.report({'ERROR'},"Hãy kiểm tra tên Action.")
            return {'CANCELLED'}
        rig.animation_data_create()
        rig.animation_data.action = clip
        rig.animation_data.action_slot = clip.slots[0]
        rig.data.pose_position = "POSE"
        rig.update_tag()
        # Combat, stance, airborne hero and orthographic reference each have a suitable frame.
        number = DATA.get("sceneForAction", (3, 3, 3, 2, 0, 2))[self.number]
        if self.number == 4 and context.scene.name == DATA["scenes"][1]:
            number = 1
        go_to(context, number, 1)
        return {'FINISHED'}

class LAMPHONG_OT_portrait(bpy.types.Operator):
    bl_idname = "lamphong.portrait"
    bl_label = "Đến gần gương mặt"
    bl_description = "Dừng ở tư thế tỉ lệ và nhìn thẳng vào mặt. Nhấn Numpad 0 để về máy quay"
    bl_options = {'UNDO'}
    def execute(self, context):
        from mathutils import Quaternion
        if context.screen and context.screen.is_animation_playing:
            bpy.ops.screen.animation_cancel(restore_frame=False)
        bpy.ops.lamphong.set_action(number=5)
        rv = context.space_data.region_3d
        rv.view_perspective = 'ORTHO'
        rv.view_rotation = Quaternion((math.sqrt(.5),math.sqrt(.5),0.,0.))
        scale = bpy.data.objects[RIG].scale.x
        rv.view_location = (0., -.084 * scale, 1.821 * scale)
        rv.view_distance = .611 * scale
        context.space_data.overlay.show_overlays = False
        return {'FINISHED'}

class LAMPHONG_PT_faces(bpy.types.Panel):
    bl_label = "Chỉnh mặt"
    bl_category = CHARACTER
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    @classmethod
    def poll(cls,context):
        return DATA["controller"] in context.scene.objects and RIG in context.scene.objects
    def draw(self, context):
        ui = self.layout
        row = ui.row(align=True)
        row.operator("lamphong.portrait", text="Cận mặt", icon='VIEWZOOM')
        row.operator("view3d.view_camera", text="Máy quay", icon='CAMERA_DATA')
        grid = ui.grid_flow(columns=2, even_columns=True, align=True)
        for i, preset in enumerate(DATA["presets"]):
            grid.operator("lamphong.apply_preset", text=preset["label"]).number = i
        row = ui.row(align=True)
        row.operator("lamphong.load_json",text="Nhập",icon='IMPORT')
        row.operator("lamphong.save_json",text="Xuất",icon='EXPORT')
        ui.separator()
        ui.prop(context.window_manager, "lp_face_part", text="")
        group = TABS[int(context.window_manager.lp_face_part)]
        col = ui.column(align=True)
        panel = controller()
        for field in SCHEMA.values():
            if field["section"] != group:
                continue
            name = field["name"]
            col.prop(panel, channel(name), text=field["label"], slider=True)
            if "choices" in field:
                index = min(field["max"], max(0, panel[name]))
                col.label(text=field["choices"][index]["label"], icon='COLOR')

"""Embedded into Chinh-mat.py when the asset is saved."""
def go_to(context, number, frame, view=0):
    names = DATA["scenes"]
    scene = bpy.data.scenes.get(names[number])
    if not scene:
        raise ValueError("Cần khôi phục tên cảnh " + names[number])
    if context.screen and context.screen.is_animation_playing:
        bpy.ops.screen.animation_cancel(restore_frame=False)
    if number == 2:
        camera = scene.objects.get(DATA["studio"][view])
        if camera is None:
            raise ValueError("Thiếu máy ảnh trong cảnh tạo hình.")
        scene.camera = camera
    context.window.scene = scene
    scene.frame_set(frame)
    rig = scene.objects.get(RIG)
    if rig and rig.mode == 'OBJECT':
        context.view_layer.objects.active = rig
        rig.select_set(True)
    if not context.screen:
        return
    for area in context.screen.areas:
        if area.type != 'VIEW_3D':
            continue
        space = area.spaces.active
        if not space.use_local_camera:
            space.camera = scene.camera
        elif area == context.area:
            space.camera = scene.camera
        space.overlay.show_overlays = False
        rv = space.region_3d
        rv.view_camera_offset = (0., 0.)
        rv.view_camera_zoom = 14 if number == 3 else 21
        rv.view_perspective = 'CAMERA'
        area.tag_redraw()

class LAMPHONG_OT_scene(bpy.types.Operator):
    bl_idname = "lamphong.scene"
    bl_label = "Đổi góc nhìn"
    bl_description = "Đổi máy quay và ánh sáng, giữ tư thế ở khung hiện tại"
    bl_options = {'UNDO'}
    number: IntProperty(min=0, max=len(DATA["scenes"]) - 1)
    view: IntProperty(min=0, max=5)
    def execute(self, context):
        try:
            rig = bpy.data.objects[RIG]
            if self.number == 4:
                return bpy.ops.lamphong.set_action(number=6)
            if rig.get("Kiếm chỉ", 0.) > .5:
                action = (4, 4, 5, 0)[self.number]
                bpy.ops.lamphong.set_action(number=action)
            go_to(context, self.number, context.scene.frame_current, self.view)
        except ValueError as err:
            self.report({'ERROR'}, str(err))
            return {'CANCELLED'}
        return {'FINISHED'}

class LAMPHONG_PT_studio(bpy.types.Panel):
    bl_label = DATA.get("outfitName", "Bạch Vũ")
    bl_category = CHARACTER
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    @classmethod
    def poll(cls, context):
        return RIG in context.scene.objects
    def draw(self, context):
        ui = self.layout
        grid = ui.grid_flow(columns=2, even_columns=True, align=True)
        for index, title in enumerate(DATA["scenes"]):
            op = grid.operator("lamphong.scene", text=title.split(" • ")[-1], depress=context.scene.name == title)
            op.number = index
        if context.scene.name == DATA["scenes"][2]:
            for start, labels in ((0, ["Trước","Bên","Sau"]), (3, ["Mặt","Góc 35°","Nghiêng"])):
                row = ui.row(align=True)
                for i, label in enumerate(labels, start):
                    is_active = context.scene.camera and context.scene.camera.name == DATA["studio"][i]
                    op = row.operator("lamphong.scene", text=label, depress=bool(is_active))
                    op.number, op.view = 2, i
        ui.separator()
        action = bpy.data.objects[RIG].animation_data.action
        grid = ui.grid_flow(columns=2, even_columns=True, align=True)
        for index, name in enumerate(DATA["actions"]):
            active = action is not None and action.name == name
            op = grid.operator("lamphong.set_action", text=name.split(" • ")[-1], depress=active)
            op.number = index
        row = ui.row(align=True)
        row.operator("screen.frame_jump", text="", icon='REW').end = False
        playing = context.screen.is_animation_playing
        row.operator("screen.animation_play", text="Dừng" if playing else "Phát", icon='PAUSE' if playing else 'PLAY')
        row.operator("render.render", text="Kết xuất", icon='RENDER_STILL')
        shading = context.space_data.shading
        row = ui.row(align=True)
        row.prop_enum(shading, "type", "SOLID", text="Xem nhanh", icon='SHADING_SOLID')
        row.prop_enum(shading, "type", "MATERIAL", text="Vật liệu", icon='SHADING_TEXTURE')

class LAMPHONG_PT_equipment(bpy.types.Panel):
    bl_label = "Trang bị"
    bl_category = CHARACTER
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    @classmethod
    def poll(cls, context):
        return RIG in context.scene.objects
    def draw(self, context):
        layout = self.layout
        rig = bpy.data.objects[RIG]
        for label in DATA["outfit"]:
            row = layout.row(align=True)
            if rig["Võ phục"] and label not in ("Võ phục","Hiện phép","Mang kiếm","Pháp luân","Huyền kim"):
                row.enabled = False
            wrist = "Giáp tay phải" if rig.get("Kiếm chỉ", 0.) > .5 else "Giáp tay trái"
            if label == "Dây chu sa" and not rig[wrist]:
                row.enabled = False
            row.prop(rig, channel(label), text=DATA["equipment_labels"].get(label, label))


classes = (
    LAMPHONG_OT_apply_preset, LAMPHONG_OT_load_json, LAMPHONG_OT_save_json,
    LAMPHONG_OT_scene, LAMPHONG_OT_set_action, LAMPHONG_OT_portrait,
    LAMPHONG_PT_studio, LAMPHONG_PT_faces, LAMPHONG_PT_equipment,
)

def install():
    owner = bpy.types.WindowManager
    if hasattr(owner, "lp_face_part"):
        del owner.lp_face_part
    owner.lp_face_part = EnumProperty(name="Bộ phận", items=[(str(i), name, "") for i,name in enumerate(TABS)])
    for cls in classes:
        old = getattr(bpy.types, cls.__name__, None)
        if issubclass(cls, bpy.types.Operator):
            old = bpy.types.Operator.bl_rna_get_subclass_py("LAMPHONG_OT_" + cls.bl_idname.split(".")[1])
        if old:
            bpy.utils.unregister_class(old)
        bpy.utils.register_class(cls)
    if not bpy.app.background:
        for screen in bpy.data.screens:
            if screen.name == "Layout":
                for area in screen.areas:
                    if area.type == 'VIEW_3D':
                        area.spaces.active.show_region_ui=True
                        area.tag_redraw()
    print(f"{CHARACTER} • Mở Layout, nhấn N và chọn {CHARACTER}")
if __name__ == "__main__":
    install()
