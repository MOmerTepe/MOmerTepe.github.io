"""Shared helpers for the scripts that build Istanbul Exchange's 3D models in Blender.

Every build_*.py script next to this file runs headless and rebuilds one .glb from nothing:

  blender --background --factory-startup --python tools/build_pieces.py -- [--qa <dir>] [--shots <dir>]

- The .glb goes to monopoly/assets/models/, the .blend it was exported from to monopoly/tools/blend/.
- --qa names the folder that holds qa_check.py (the asset review gate); each asset is checked before export.
- --shots writes a contact sheet per asset into the given folder.

Everything is modelled in the game's own frame and units: y is up, +z faces the player, 1 unit is about
4 cm. finish() turns that into Blender's z-up frame, and the glTF exporter turns it back, so a point
written here as (x, y, z) is the same (x, y, z) in three.js.
"""
import json
import math
import os
import struct
import sys
from math import cos, pi, sin

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

TAU = 2 * pi
HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', 'assets', 'models'))
BLENDS = os.path.join(HERE, 'blend')
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def option(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV and ARGV.index(name) + 1 < len(ARGV) else default


# ---------------------------------------------------------------- geometry, in game coordinates (y up)

def transform(bm, at=(0, 0, 0), rot=(0, 0, 0), scale=1):
    """Scale, turn (three.js order: x, then y, then z axes of the turned frame) and move a part."""
    if isinstance(scale, (int, float)):
        scale = (scale, scale, scale)
    matrix = (Matrix.Translation(at) @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y')
              @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Diagonal((*scale, 1)))
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    if scale[0] * scale[1] * scale[2] < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def join(*parts):
    """Put several parts into one. The parts are used up."""
    out = bmesh.new()
    for part in parts:
        if part is None:
            continue
        mesh = bpy.data.meshes.new('join')
        part.to_mesh(mesh)
        part.free()
        out.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    return out


def copy(bm):
    return bm.copy()


def outward(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def fillet(profile, radius=.01, steps=3, keep=()):
    """Round the corners of a 2D outline. keep lists the corners to leave sharp."""
    out = []
    count = len(profile)
    for i, point in enumerate(profile):
        if i == 0 or i == count - 1 or i in keep:
            out.append(tuple(point))
            continue
        p, a, b = Vector(point), Vector(profile[i - 1]), Vector(profile[i + 1])
        to_a, to_b = a - p, b - p
        if to_a.length < 1e-9 or to_b.length < 1e-9 or abs(to_a.normalized().dot(to_b.normalized())) > .995:
            out.append(tuple(point))
            continue
        half = to_a.angle(to_b) / 2
        reach = min(radius / max(math.tan(half), 1e-6), to_a.length * .45, to_b.length * .45)
        start, end = p + to_a.normalized() * reach, p + to_b.normalized() * reach
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple((1 - t) ** 2 * start + 2 * t * (1 - t) * p + t * t * end))
    return out


def spline(points, steps=8, closed=False):
    """A smooth curve (Catmull-Rom) through 2D or 3D points."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    out = []
    spans = n if closed else n - 1
    for i in range(spans):
        a = pts[(i - 1) % n] if closed else pts[max(0, i - 1)]
        b, c = pts[i % n], pts[(i + 1) % n]
        d = pts[(i + 2) % n] if closed else pts[min(n - 1, i + 2)]
        for k in range(steps):
            t = k / steps
            out.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        out.append(pts[-1])
    return [tuple(p) for p in out]


def lathe(profile, seg=48, arc=TAU):
    """Spin an outline of (radius, height) points about the y axis. Run the outline from the bottom centre
    outward and up, so the faces look out."""
    bm = bmesh.new()
    full = arc >= TAU - 1e-9
    rings = []
    for r, y in profile:
        if r < 1e-9:
            rings.append([bm.verts.new((0, y, 0))])
        else:
            rings.append([bm.verts.new((r * sin(arc * i / seg), y, r * cos(arc * i / seg))) for i in range(seg if full else seg + 1)])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(seg):
            j = (i + 1) % seg if full else i + 1
            if len(a) == 1:
                face = (a[0], b[j], b[i])
            elif len(b) == 1:
                face = (a[i], a[j], b[0])
            else:
                face = (a[i], a[j], b[j], b[i])
            try:
                bm.faces.new(face)
            except ValueError:
                pass
    return bm


def cylinder(top, bottom, height, seg=32, bevel=0, steps=2):
    """Like three.js CylinderGeometry: centred, along y. A radius of 0 makes a cone."""
    profile = [(0, -height / 2), (bottom, -height / 2), (top, height / 2), (0, height / 2)]
    profile = [p for i, p in enumerate(profile) if not (p[0] < 1e-9 and 0 < i < 3)]
    if bevel:
        profile = fillet(profile, bevel, steps)
    return lathe(profile, seg)


def box(w, h, d, bevel=0, steps=2):
    """A box centred on the origin, w along x, h along y, d along z, with rounded edges."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(w, h, d) * .49), segments=steps, profile=.5, affect='EDGES')
    return bm


def bevel(bm, offset, steps=2, where=None, angle=None):
    """Round edges: all of them, those where(edge) is true, or those sharper than angle (radians)."""
    edges = [e for e in bm.edges if (where(e) if where else True) and (angle is None or (len(e.link_faces) == 2 and e.calc_face_angle(0) > angle))]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=offset, segments=steps, profile=.5, affect='EDGES')
    return bm


def sphere(radius, seg=32, rings=16, scale=None):
    """A sphere with its poles on the y axis."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=radius)
    transform(bm, rot=(-pi / 2, 0, 0))
    if scale:
        transform(bm, scale=scale)
    return bm


def ico(radius, level=2, scale=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=level, radius=radius)
    if scale:
        transform(bm, scale=scale)
    return bm


def tube(path, radius, seg=12, closed=False, cap=True):
    """Sweep a circle along a path. radius is a number, a list (one per point) or a function of 0..1."""
    pts = [Vector(p) for p in path]
    n = len(pts)
    if callable(radius):
        radii = [radius(i / (n - 1)) for i in range(n)]
    elif isinstance(radius, (int, float)):
        radii = [radius] * n
    else:
        radii = list(radius)
    tangents = []
    for i in range(n):
        a = pts[(i - 1) % n] if closed else pts[max(0, i - 1)]
        b = pts[(i + 1) % n] if closed else pts[min(n - 1, i + 1)]
        tangents.append((b - a).normalized())
    normal = tangents[0].orthogonal().normalized()
    bm = bmesh.new()
    rings = []
    for i in range(n):
        if i:
            axis = tangents[i - 1].cross(tangents[i])
            if axis.length > 1e-9:
                normal = Matrix.Rotation(tangents[i - 1].angle(tangents[i]), 3, axis.normalized()) @ normal
        normal = (normal - tangents[i] * normal.dot(tangents[i])).normalized()
        side = tangents[i].cross(normal)
        rings.append([bm.verts.new(pts[i] + (normal * cos(TAU * k / seg) + side * sin(TAU * k / seg)) * radii[i]) for k in range(seg)])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if cap and not closed:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    return outward(bm)


def torus(ring, radius, seg=48, tube_seg=14, arc=TAU):
    """Like three.js TorusGeometry: in the xy plane, about the z axis."""
    closed = arc >= TAU - 1e-9
    count = seg if closed else seg + 1
    return tube([(ring * cos(arc * i / seg), ring * sin(arc * i / seg), 0) for i in range(count)], radius, tube_seg, closed=closed)


def capsule(radius, length, seg=20):
    """A cylinder along y with round ends; length is the straight part."""
    arc = [(radius * sin(pi / 2 * k / 5), -length / 2 - radius * cos(pi / 2 * k / 5)) for k in range(6)]
    return lathe(arc + [(r, -y) for r, y in reversed(arc)], seg)


def prism(outline, depth, bevel_size=0, steps=2):
    """A flat outline in the xy plane, pushed out along z from 0 to depth."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in outline])
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, 0, depth), verts=[v for v in out['geom'] if isinstance(v, bmesh.types.BMVert)])
    outward(bm)
    if bevel_size:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel_size, segments=steps, profile=.5, affect='EDGES')
    return bm


def loft(rings, cap=True, closed=True):
    """Skin a row of rings (lists of points, all the same length)."""
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    count = len(rows[0])
    for a, b in zip(rows, rows[1:]):
        for k in range(count if closed else count - 1):
            bm.faces.new((a[k], a[(k + 1) % count], b[(k + 1) % count], b[k]))
    if cap and closed:
        bm.faces.new(rows[0])
        bm.faces.new(list(reversed(rows[-1])))
    return outward(bm)


def grid(rows, thickness=0):
    """A surface through a grid of points (rows of equal length), with optional thickness."""
    bm = bmesh.new()
    verts = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(verts, verts[1:]):
        for k in range(len(a) - 1):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if thickness:
        bm = modify(bm, ('SOLIDIFY', dict(thickness=thickness, offset=0)))
    return bm


def radial(make, count, start=0):
    """count copies of make(i, angle) turned about the y axis."""
    return join(*[transform(make(i, start + TAU * i / count), rot=(0, start + TAU * i / count, 0)) for i in range(count)])


def mirror(bm, axis='x'):
    """The part and its mirror image."""
    other = bm.copy()
    transform(other, scale={'x': (-1, 1, 1), 'y': (1, -1, 1), 'z': (1, 1, -1)}[axis])
    return join(bm, other)


# ---------------------------------------------------------------- modifiers on loose parts

def modify(bm, *mods, others=()):
    """Run a part through modifiers and return the result. Each mod is (TYPE, {property: value})."""
    mesh = bpy.data.meshes.new('modify')
    bm.to_mesh(mesh)
    bm.free()
    for index in range(8):
        mesh.materials.append(_slot_material(index))
    obj = bpy.data.objects.new('modify', mesh)
    bpy.context.scene.collection.objects.link(obj)
    for kind, props in mods:
        mod = obj.modifiers.new(kind.lower(), kind)
        for key, value in props.items():
            setattr(mod, key, value)
    result = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    out = bmesh.new()
    out.from_mesh(result)
    bpy.data.meshes.remove(result)
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    for other in others:
        data = other.data
        bpy.data.objects.remove(other)
        bpy.data.meshes.remove(data)
    return out


def _slot_material(index):
    return bpy.data.materials.get('_slot%d' % index) or bpy.data.materials.new('_slot%d' % index)


def _helper(bm):
    mesh = bpy.data.meshes.new('cutter')
    bm.to_mesh(mesh)
    bm.free()
    for index in range(8):
        mesh.materials.append(_slot_material(index))
    obj = bpy.data.objects.new('cutter', mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.hide_render = True
    return obj


def cut(bm, cutter, operation='DIFFERENCE', slot=None):
    """Boolean a part with another. slot gives the faces the cutter leaves behind their own material slot."""
    if slot is not None:
        for face in cutter.faces:
            face.material_index = slot
    helper = _helper(outward(cutter))
    return modify(outward(bm), ('BOOLEAN', dict(operation=operation, solver='EXACT', object=helper)), others=[helper])


def subsurf(bm, levels=2):
    return modify(bm, ('SUBSURF', dict(levels=levels, render_levels=levels)))


def triangles(bm):
    return sum(len(face.verts) - 2 for face in bm.faces)


def fuse(*parts, voxel=.006, smooth=6, factor=.5, tris=8000):
    """Melt parts into one skin, the way a cast figure has no seams, then thin the mesh to about tris."""
    bm = modify(join(*parts), ('REMESH', dict(mode='VOXEL', voxel_size=voxel, adaptivity=0, use_smooth_shade=True)),
                ('SMOOTH', dict(factor=factor, iterations=smooth)))
    largest_island(bm)
    count = triangles(bm)
    if count > tris:
        bm = modify(bm, ('DECIMATE', dict(ratio=tris / count)))
    return bm


def largest_island(bm):
    """Drop everything but the biggest connected shell (remeshing leaves bubbles where parts enclose a gap)."""
    seen, islands = set(), []
    for vert in bm.verts:
        if vert in seen:
            continue
        island, stack = [], [vert]
        seen.add(vert)
        while stack:
            v = stack.pop()
            island.append(v)
            for edge in v.link_edges:
                other = edge.other_vert(v)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        islands.append(island)
    islands.sort(key=len)
    for island in islands[:-1]:
        bmesh.ops.delete(bm, geom=island, context='VERTS')
    return bm


def decimate(bm, tris):
    count = triangles(bm)
    return modify(bm, ('DECIMATE', dict(ratio=tris / count))) if count > tris else bm


# ---------------------------------------------------------------- texture coordinates

def uv_box(bm, scale=1, grain='x'):
    """Box-project texture coordinates. The texture's u runs along the grain axis where a face allows it."""
    layer = bm.loops.layers.uv.verify()
    g = 'xyz'.index(grain)
    for face in bm.faces:
        n = face.normal
        axis = max(range(3), key=lambda k: abs(n[k]))
        u_axis = g if axis != g else (g + 1) % 3
        v_axis = 3 - axis - u_axis
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = (co[u_axis] * scale, co[v_axis] * scale)
    return bm


def uv_lathe(bm, scale=1):
    """Wrap texture coordinates round a turned part: u runs up it (the grain), v goes round."""
    layer = bm.loops.layers.uv.verify()
    radius = max((math.hypot(v.co.x, v.co.z) for v in bm.verts), default=1)
    turns = max(1, round(TAU * radius * scale))
    bm.normal_update()
    for face in bm.faces:
        if abs(face.normal.y) > .7:
            # Flat rings and caps are laid out from above, so they still get a proper patch of the texture.
            for loop in face.loops:
                loop[layer].uv = (loop.vert.co.x * scale, loop.vert.co.z * scale)
            continue
        centre = face.calc_center_median()
        base = math.atan2(centre.x, centre.z)
        for loop in face.loops:
            co = loop.vert.co
            angle = math.atan2(co.x, co.z) if math.hypot(co.x, co.z) > 1e-6 else base
            if angle - base > pi:
                angle -= TAU
            elif base - angle > pi:
                angle += TAU
            loop[layer].uv = (co.y * scale, angle / TAU * turns)
    return bm


def uv_planar(bm, size, centre=(0, 0)):
    """Lay the part flat from above: u along x, v along -z, the square of the given size mapped to 0..1."""
    layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = ((co.x - centre[0]) / size + .5, .5 - (co.z - centre[1]) / size)
    return bm


# ---------------------------------------------------------------- materials

def material(name, color, metallic=0, roughness=.5, coat=0, coat_roughness=.1, emission=None, strength=0,
             alpha=1, double_sided=False, texture=None, normal=None, normal_strength=1):
    """A Principled material the glTF exporter understands. color is '#rrggbb'. texture and normal are images."""
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    rgb = _linear(color)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, alpha)
    mat.metallic, mat.roughness = metallic, roughness
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    inputs = bsdf.inputs
    inputs['Base Color'].default_value = (*rgb, 1)
    inputs['Metallic'].default_value = metallic
    inputs['Roughness'].default_value = roughness
    inputs['Coat Weight'].default_value = coat
    inputs['Coat Roughness'].default_value = coat_roughness
    if emission:
        inputs['Emission Color'].default_value = (*_linear(emission), 1)
        inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        inputs['Alpha'].default_value = alpha
        mat.surface_render_method = 'BLENDED'
    mat.use_backface_culling = not double_sided
    if texture:
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = texture
        mix = tree.nodes.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1
        tree.links.new(image.outputs['Color'], mix.inputs['A'])
        mix.inputs['B'].default_value = (*rgb, 1)
        tree.links.new(mix.outputs['Result'], inputs['Base Color'])
    if normal:
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = normal
        bump = tree.nodes.new('ShaderNodeNormalMap')
        bump.inputs['Strength'].default_value = normal_strength
        tree.links.new(image.outputs['Color'], bump.inputs['Color'])
        tree.links.new(bump.outputs['Normal'], inputs['Normal'])
    return mat


def _linear(color):
    value = int(color.lstrip('#'), 16)
    return tuple((c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in (((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255))


def image_from_pixels(name, width, height, pixels, data=False):
    """A packed image from a float RGBA buffer (rows from the bottom)."""
    image = bpy.data.images.new(name, width, height, alpha=False, is_data=data)
    image.pixels.foreach_set(pixels)
    path = os.path.join(bpy.app.tempdir, name + '.png')
    image.filepath_raw, image.file_format = path, 'PNG'
    image.save()
    image.pack()
    if data:
        image.colorspace_settings.name = 'Non-Color'
    return image


def wood_images(size=1024, seed=7):
    """A tileable wood figure (pale, so a material's colour tints it) and its normal map. Grain runs along u."""
    import numpy as np
    rng = np.random.default_rng(seed)
    v, u = np.meshgrid(np.arange(size) / size, np.arange(size) / size, indexing='ij')
    # Long streaks: many sine bands across v, slowly wandering along u.
    wander = sum(np.sin(TAU * (k * u + rng.random())) * .007 / k for k in (1, 2, 3))
    height = np.zeros((size, size))
    for k in range(1, 70):
        f = int(rng.integers(3, 110))
        height += np.sin(TAU * (f * (v + wander * (1 + rng.random())) + rng.random()) + np.sin(TAU * (rng.integers(1, 4) * u + rng.random())) * .9) * rng.random() / (1 + f * .035)
    # Pores: short dark dashes along the grain.
    pores = np.zeros((size, size))
    for _ in range(9000):
        y, x, length = int(rng.integers(size)), int(rng.integers(size)), int(rng.integers(6, 34))
        pores[y, np.arange(x, x + length) % size] += .3 + rng.random() * .5
    height = (height - height.min()) / (height.max() - height.min())
    tone = .7 + .3 * height - np.clip(pores, 0, 1) * .1
    rgb = np.stack([np.clip(tone * 1.0, 0, 1), np.clip(tone * .93, 0, 1), np.clip(tone * .84, 0, 1), np.ones_like(tone)], axis=-1)
    color = image_from_pixels('T_Wood', size, size, rgb.astype(np.float32).ravel())
    relief = height * .5 - np.clip(pores, 0, 1) * .5
    small = relief.reshape(size // 2, 2, size // 2, 2).mean(axis=(1, 3))
    dx = (np.roll(small, -1, 1) - np.roll(small, 1, 1)) * 2.4
    dy = (np.roll(small, -1, 0) - np.roll(small, 1, 0)) * 2.4
    length = np.sqrt(dx * dx + dy * dy + 1)
    nrm = np.stack([-dx / length * .5 + .5, -dy / length * .5 + .5, 1 / length * .5 + .5, np.ones_like(length)], axis=-1)
    normal = image_from_pixels('T_WoodNormal', size // 2, size // 2, nrm.astype(np.float32).ravel(), data=True)
    return color, normal


# ---------------------------------------------------------------- assets

ASSETS = []


class Asset:
    """One named model: parts are added in game coordinates, each with a material."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.bm.loops.layers.uv.verify()
        self.bm.faces.layers.int.new('soft')
        self.materials = []

    def add(self, part, mat, at=None, rot=None, scale=None, soft=False):
        """soft parts (cast, organic) are shaded smooth everywhere, whatever the angle between faces."""
        if at or rot or scale:
            transform(part, at or (0, 0, 0), rot or (0, 0, 0), scale or 1)
        if mat.name not in [m.name for m in self.materials]:
            self.materials.append(mat)
        index = [m.name for m in self.materials].index(mat.name)
        layer = part.faces.layers.int.get('soft') or part.faces.layers.int.new('soft')
        for face in part.faces:
            face.material_index = index
            face[layer] = 1 if soft else 0
        self._merge(part)
        return self

    def add_slots(self, part, mats):
        """A part whose faces already carry slots 0..n-1, standing for the given materials."""
        mapping = []
        for mat in mats:
            if mat.name not in [m.name for m in self.materials]:
                self.materials.append(mat)
            mapping.append([m.name for m in self.materials].index(mat.name))
        for face in part.faces:
            face.material_index = mapping[min(face.material_index, len(mapping) - 1)]
        self._merge(part)
        return self

    def _merge(self, part):
        if not part.loops.layers.uv:
            # Fresh parts may not have their face normals yet, and the box projection is chosen by them.
            part.normal_update()
            uv_box(part, .25)
        if not part.faces.layers.int.get('soft'):
            part.faces.layers.int.new('soft')
        mesh = bpy.data.meshes.new('part')
        part.to_mesh(mesh)
        part.free()
        self.bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)

    def finish(self, angle=38, weighted=False, ao=0, ao_reach=.12, uv=False, weld=1e-5, flat=False):
        """Make the Blender object. angle is where smooth shading breaks; ao bakes cavity shading into
        vertex colours (0 = none, 1 = full); uv keeps texture coordinates."""
        bm = self.bm
        # Game frame to Blender's: (x, y, z) -> (x, -z, y).
        bmesh.ops.transform(bm, matrix=Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=bm.verts)
        if weld:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
        limit = math.radians(angle)
        for face in bm.faces:
            face.smooth = not flat
        soft = bm.faces.layers.int.get('soft')
        for edge in bm.edges:
            edge.smooth = all(face[soft] for face in edge.link_faces) or not (len(edge.link_faces) == 2 and edge.calc_face_angle(0) > limit)
        bm.faces.layers.int.remove(soft)
        if not uv:
            bm.loops.layers.uv.remove(bm.loops.layers.uv.active)
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        if mesh.validate():
            print('note: %s had invalid geometry, repaired' % self.name)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if weighted:
            mod = obj.modifiers.new('weighted', 'WEIGHTED_NORMAL')
            mod.keep_sharp, mod.weight = True, 60
        if ao:
            bake_ao(obj, ao, ao_reach)
        mesh.calc_loop_triangles()
        ASSETS.append(obj)
        return obj


_DIRECTIONS = None


def bake_ao(obj, strength=.8, reach=.12, samples=40):
    """Cavity shading in vertex colours: each corner is darkened by how much of the sky its neighbourhood hides."""
    global _DIRECTIONS
    import random
    if _DIRECTIONS is None:
        rng = random.Random(3)
        _DIRECTIONS = []
        while len(_DIRECTIONS) < samples:
            v = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0, 1)))
            if 1e-3 < v.length <= 1:
                _DIRECTIONS.append(v.normalized())
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    tree = BVHTree.FromBMesh(bm)
    shade = []
    for vert in bm.verts:
        n = vert.normal
        if n.length < 1e-6:
            shade.append(1)
            continue
        tangent = n.orthogonal().normalized()
        side = n.cross(tangent)
        origin = vert.co + n * (reach * .02)
        hidden = 0
        for d in _DIRECTIONS:
            ray = tangent * d.x + side * d.y + n * d.z
            hit = tree.ray_cast(origin, ray, reach)
            if hit[0] is not None:
                hidden += (1 - hit[3] / reach) * d.z
        shade.append(1 - strength * min(1, hidden / (sum(d.z for d in _DIRECTIONS) * .6)))
    bm.free()
    colors = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    flat = []
    for value in shade:
        flat.extend((value, value, value, 1))
    colors.data.foreach_set('color', flat)
    mesh.color_attributes.active_color = colors
    mesh.color_attributes.render_color_index = mesh.color_attributes.find('Col')


# ---------------------------------------------------------------- review, export

def start():
    """An empty scene to build in."""
    for collection in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.images):
        for item in list(collection):
            collection.remove(item)
    ASSETS.clear()


def review(assets=None):
    """Run the QA gate and the contact sheets asked for on the command line. Returns the failures."""
    assets = assets or ASSETS
    failures = {}
    qa_dir, shots = option('--qa'), option('--shots')
    only = option('--only')
    if qa_dir:
        sys.path.insert(0, qa_dir)
        import qa_check
        for obj in assets:
            if only and not any(part in obj.name for part in only.split(',')):
                continue
            result = qa_check.run(objects=[obj.name], profile='game', uv=bool(obj.data.uv_layers))
            mesh = obj.data
            print('QA %-22s %s tris=%d size=%s' % (obj.name, 'pass' if result['pass'] else 'FAIL', len(mesh.loop_triangles), tuple(round(v, 3) for v in obj.dimensions)))
            for message in result['errors']:
                print('   error:', message)
            for message in result['warnings']:
                print('   warn :', message)
            if not result['pass']:
                failures[obj.name] = result['errors']
    if shots:
        sys.path.insert(0, option('--qa') or HERE)
        import review_shots
        os.makedirs(shots, exist_ok=True)
        for obj in assets:
            if only and not any(part in obj.name for part in only.split(',')):
                continue
            for other in assets:
                other.hide_render = other is not obj
                other.hide_viewport = other is not obj
            review_shots.run(objects=[obj.name], out=os.path.join(shots, obj.name + '.png'), mode=option('--mode', 'material'), res=int(option('--res', '420')))
        for other in assets:
            other.hide_render = other.hide_viewport = False
    return failures


def export(filename, assets=None, spacing=None):
    """Write the .glb (every asset at the origin, in its own frame) and the .blend it came from."""
    assets = assets or ASSETS
    os.makedirs(MODELS, exist_ok=True)
    os.makedirs(BLENDS, exist_ok=True)
    path = os.path.join(MODELS, filename)
    for obj in bpy.data.objects:
        obj.select_set(obj in assets)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
                              export_image_format='WEBP', export_image_quality=82, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True, export_animations=False, export_cameras=False,
                              export_lights=False, export_extras=False, export_skins=False, export_morph=False)
    # In the .blend the assets stand in a row, so each can be looked at; the game ignores where a root stands.
    x = 0
    for obj in assets:
        half = max(obj.dimensions.x, .2) / 2
        gap = spacing if spacing is not None else max(.15, half * .5)
        x += half
        obj.location.x = x
        x += half + gap
    for mat in [m for m in bpy.data.materials if m.name.startswith('_slot')]:
        bpy.data.materials.remove(mat)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 copies next to the sources
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLENDS, os.path.splitext(filename)[0] + '.blend'), compress=True)
    summary = glb_summary(path)
    print('EXPORT %s %.1f KB: %d nodes, %d meshes, %d materials, %d images, %d triangles' % (
        filename, os.path.getsize(path) / 1024, summary['nodes'], summary['meshes'], summary['materials'], summary['images'], summary['triangles']))
    return path


def glb_summary(path):
    with open(path, 'rb') as handle:
        handle.read(12)
        length, _ = struct.unpack('<II', handle.read(8))
        data = json.loads(handle.read(length))
    tris = 0
    for mesh in data.get('meshes', []):
        for prim in mesh['primitives']:
            accessor = prim.get('indices')
            tris += data['accessors'][accessor]['count'] // 3 if accessor is not None else data['accessors'][prim['attributes']['POSITION']]['count'] // 3
    return dict(nodes=len(data.get('nodes', [])), meshes=len(data.get('meshes', [])), materials=len(data.get('materials', [])),
                images=len(data.get('images', [])), triangles=tris, names=[n.get('name') for n in data.get('nodes', [])],
                material_names=[m.get('name') for m in data.get('materials', [])], extensions=data.get('extensionsUsed', []))
