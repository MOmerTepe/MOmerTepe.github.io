"""Export the Blob Character Framework as the game's character kit (assets/blob-kit.glb).

Run headless on the framework's .blend (the .blend itself is never saved):
  blender --background --factory-startup <framework>/blob_character_framework.blend \
          --python tools/export_blob_kit.py -- assets/blob-kit.glb

What goes in the kit, all in the framework's own units (1.56 tall, feet at 0):
- Blob_Body: torso and legs rebuilt with the framework's own builders, without arms (the game
  draws stretchy arms so hands can reach the dice, money and cards), remeshed and decimated.
- Blob_Hand_R / Blob_Hand_L: the framework's handshake hand cut at the wrist, origin at the wrist,
  fingers along +Z (+Y once exported), the left one mirrored.
- Blob_Eye_L / Blob_Eye_R / Blob_Mouth (with Smile, Surprised and Smirk morph targets).
- Every accessory (Acc_Hat_*, Acc_Eye_*, Acc_Neck_*, Acc_Chest_*) at its rest fit. Procedural
  fabrics are baked to small color textures; flat materials export as they are.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

FRAMEWORK = os.path.dirname(bpy.data.filepath)
sys.path.insert(0, FRAMEWORK)
from modules import base_character as bc  # noqa: E402  (the framework's own geometry builders)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'blob-kit.glb')
BAKE_SIZE = 512
BODY_TRIS, HAND_TRIS, ACCESSORY_TRIS = 6000, 2400, 3500
scene = bpy.context.scene
kit = bpy.data.collections.new('BlobKit')
scene.collection.children.link(kit)


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def free_object(obj):
    """Detach from drivers, parents and modifiers, keeping its rest-pose world placement."""
    world = obj.matrix_world.copy()
    obj.animation_data_clear()
    if obj.type == 'MESH' and obj.data.shape_keys:
        obj.data.shape_keys.animation_data_clear()
        for key in obj.data.shape_keys.key_blocks:
            key.value = 0.0
    obj.parent = None
    obj.matrix_world = world
    obj.modifiers.clear()
    obj.hide_viewport = obj.hide_render = False
    kit.objects.link(obj)
    obj.hide_set(False)


def apply_modifier(obj, kind, **settings):
    activate(obj)
    mod = obj.modifiers.new(kind.lower(), kind)
    for key, value in settings.items():
        setattr(mod, key, value)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def decimate(obj, tris):
    if triangles(obj) > tris:
        apply_modifier(obj, 'DECIMATE', ratio=tris / triangles(obj))


def clay(obj, voxel):
    apply_modifier(obj, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0.0, use_smooth_shade=True)
    apply_modifier(obj, 'SMOOTH', factor=0.55, iterations=8)


def mesh_object(name, bm):
    obj = bc._make_mesh_obj(name, bm, kit)
    obj.data.materials.append(bpy.data.materials['Mat_Blob_Body'])
    return obj


# Freeze the rest fit before anything moves: every accessory, the eyes and the mouth.
bpy.context.view_layer.update()
parts = [o for o in bpy.data.objects if o.type == 'MESH' and (o.name.startswith('Acc_') or o.name in ('Blob_Eye_L', 'Blob_Eye_R', 'Blob_Mouth'))]
for obj in parts:
    free_object(obj)
    if obj.name.startswith('Acc_'):
        decimate(obj, ACCESSORY_TRIS)
bpy.context.view_layer.update()

# Body without arms, fused like the framework's own body.
bpy.data.objects['Blob_Body'].name = '_framework_body'  # free the name for the armless body
torso = mesh_object('Blob_Body', bc._build_torso_bmesh())
legs = mesh_object('_legs', bc._build_legs_bmesh())
activate(torso); legs.select_set(True); bpy.ops.object.join()
clay(torso, 0.016)
decimate(torso, BODY_TRIS)
for poly in torso.data.polygons:
    poly.use_smooth = True

# Hand: the framework's handshake arm, cut just before the wrist and re-centred there.
hand = mesh_object('Blob_Hand_R', bc._build_right_arm_handshake_bmesh())
clay(hand, 0.0065)
elbow, wrist = Vector((-0.52, -0.31, 0.66)), Vector((-0.54, -0.43, 0.65))
along = (wrist - elbow).normalized()
cut = wrist - along * 0.035
bm = bmesh.new(); bm.from_mesh(hand.data)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=cut, plane_no=along, clear_inner=True)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
bm.transform(along.rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4() @ Matrix.Translation(-cut))
bm.to_mesh(hand.data); bm.free()
decimate(hand, HAND_TRIS)
for poly in hand.data.polygons:
    poly.use_smooth = True
left = hand.copy(); left.data = hand.data.copy(); left.name = 'Blob_Hand_L'; kit.objects.link(left)
bm = bmesh.new(); bm.from_mesh(left.data)
bm.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
bm.to_mesh(left.data); bm.free()


# Bake procedural fabrics (any Principled base color fed by nodes) to one texture per accessory.
def procedural(mat):
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat and mat.use_nodes else None
    return bsdf if bsdf and bsdf.inputs['Base Color'].is_linked else None


KEEP_LINKED = {'Mat_Blob_Body', 'Mat_Bowtie_Purple', 'Mat_Collar_Match'}  # the game recolors these itself
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 1
bake_dir = bpy.app.tempdir
for obj in [o for o in parts if o.name.startswith('Acc_')]:
    mats = [s.material for s in obj.material_slots]
    if not any(procedural(m) and m.name not in KEEP_LINKED for m in mats):
        continue
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    image = bpy.data.images.new(obj.name + '_color', BAKE_SIZE, BAKE_SIZE)
    for slot in obj.material_slots:
        slot.material = slot.material.copy()
        node = slot.material.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        slot.material.node_tree.nodes.active = node
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=8, use_clear=True)
    image.filepath_raw = os.path.join(bake_dir, obj.name + '.png'); image.file_format = 'PNG'; image.save()
    for slot in obj.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.active
        bsdf = procedural(slot.material)
        if bsdf:
            tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
            slot.material.name = slot.material.name.split('.')[0] + '_Baked'
        else:
            tree.nodes.remove(node)
            slot.material = bpy.data.materials[slot.material.name.split('.')[0]]
for mat in bpy.data.materials:
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat.use_nodes else None
    if bsdf and bsdf.inputs['Normal'].is_linked:  # procedural bumps do not export
        mat.node_tree.links.remove(bsdf.inputs['Normal'].links[0])

# Export the kit only.
bpy.ops.object.select_all(action='DESELECT')
for obj in kit.objects:
    if not obj.name.startswith('_'):
        obj.select_set(True)
options = dict(filepath=OUT, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
               export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
               export_image_format='JPEG', export_jpeg_quality=85, export_morph=True, export_morph_normal=False,
               export_skins=False, export_animations=False, export_cameras=False, export_lights=False, export_extras=False)
known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
bpy.ops.export_scene.gltf(**{k: v for k, v in options.items() if k in known})
counts = {o.name: triangles(o) for o in kit.objects if o.select_get()}
print('BLOB KIT', OUT, os.path.getsize(OUT), 'bytes,', sum(counts.values()), 'triangles in', len(counts), 'meshes')
for name, faces in sorted(counts.items()):
    print('  ', name, faces)
