# Convert .blend / .fbx / .obj / .gltf to .usdc with Blender (textures exported alongside).
import sys, bpy, os
src, dst = sys.argv[1], sys.argv[2]
if src.endswith('.blend'):
    bpy.ops.wm.open_mainfile(filepath=src)
elif src.lower().endswith(('.gltf', '.glb')):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
elif src.lower().endswith('.obj'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(filepath=src)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=src)
# relink missing images to the pack's textures folder
texdir = sys.argv[3] if len(sys.argv) > 3 else None
if texdir:
    files = {f.lower(): os.path.join(texdir, f) for f in os.listdir(texdir)}
    for img in bpy.data.images:
        base = os.path.basename(img.filepath or img.name).lower()
        stem = os.path.splitext(base)[0]
        hit = files.get(base) or next((p for f, p in files.items() if os.path.splitext(f)[0] == stem), None)
        if hit: img.filepath = hit
# bake rigged meshes into their posed shape (USD skeletons are not evaluated by the baker)
if os.environ.get('APPLY_POSE'):
    for o in bpy.data.objects: o.hide_set(False); o.hide_viewport = False
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if meshes:
        bpy.ops.object.select_all(action='DESELECT')
        for o in meshes: o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.convert(target='MESH')
    for o in [o for o in bpy.data.objects if o.type == 'ARMATURE']: bpy.data.objects.remove(o)
bpy.ops.wm.usd_export(filepath=dst, export_textures_mode='NEW', export_materials=True, selected_objects_only=False, export_global_up_selection='Y', export_global_forward_selection='NEGATIVE_Z')
print('ok', dst, len(bpy.data.objects), 'objects', [ (o.name, o.type) for o in bpy.data.objects][:20])
