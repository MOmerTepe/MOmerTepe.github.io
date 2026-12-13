"""Build assets/models/city.glb: the 3D city that stands on the board's map.

  blender --background --factory-startup --python tools/build_city.py -- [--qa <dir>] [--shots <dir>] [--only <name>] [--atlas <png>]

tools/map/city.py lays the city out from OpenStreetMap (assets/map/city.bin); this file makes the models it places.
Thousands of them stand on the board at once, so they are low-poly: the detail is in silhouettes, in one shared
facade texture, and in ambient occlusion baked into the vertex colours.

- Buildings (the TYPES of tools/map/city.py: Apt_A ... Shed) are UNIT models: x and z from -.5 to .5, y from 0 to
  1 with the roof, the street front facing +z. The game stretches each to its lot and height and draws them
  instanced. Walls and flat roofs are CityAtlas, whose texture holds every facade (and a second texture of lit
  windows, which the game turns up at night); pitched roofs are CityTiles. Both are white and take a colour per
  building.
- Trees (Tree_Plane, Tree_Round, Tree_Pine, Tree_Cypress, Shrub): unit trees, base at the origin and 1 high, in one
  material (CityLeaf, white, a colour per tree) with the trunk painted into the vertex colours.
- Mosque_Local, Mosque_Local2 (one and two minarets) and Church_Local: the neighbourhood mosques and churches, unit
  models (the hall 1 wide) in one material, CityWorship, painted by vertex colour.
- Landmarks have their real proportions, one model unit to 100 m: Sophia, Mosque_Grand (with its courtyard; its
  minarets are Minaret, placed by the game), Mosque_Small, Galata, Maiden, Station, Broadcast, Palace, Lighthouse,
  Keep and CityFerry.
- Bridges are built at their real lengths from assets/map/istanbul.js, in board units, each along +x from its first
  end: Bridge_July15, Bridge_Galata, Bridge_Ataturk, Bridge_Metro, Bridge_Halic.
- CityWalls_A/B/C, CityRoof_Gable/Hip, Cypress and RoundTree are the simpler kit the window view (outside.js)
  paints in flat colours.
Materials the game lights at night: CityAtlas (its emissive texture), CityWindow, CityLamp, BridgeCable, BroadcastGlow.
"""
import json
import os
import random
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from modelkit import *  # noqa: E402,F403
from modelkit import _linear  # noqa: E402

start()
ONLY = option('--only')
TEMP = 7
KM = 1.35
METRE = 1 / (KM * 1000)   # board units per metre
HEIGHT = 1.6              # heights stand this much taller on the board than in life, as in tools/map/city.py
WIDE = 1.8                # and bridge decks this much wider


def wanted(name):
    return not ONLY or any(part in name for part in ONLY.split(','))


def at(part, x=0, y=0, z=0, yaw=0):
    return transform(part, at=(x, y, z), rot=(0, yaw, 0))


def drop(bm, test):
    """Delete the faces test(face) picks: the undersides nobody sees."""
    bm.normal_update()
    faces = [f for f in bm.faces if test(f)]
    if faces:
        bmesh.ops.delete(bm, geom=faces, context='FACES_ONLY')
    return bm


def floorless(bm, y=0):
    return drop(bm, lambda f: f.normal.y < -.9 and abs(f.calc_center_median().y - y) < 1e-4)


def block(w, h, d, x=0, y0=0, z=0, bottom=False, yaw=0):
    """A box standing on y0; without its bottom unless asked."""
    bm = at(box(w, h, d), x, y0 + h / 2, z, yaw)
    return bm if bottom else floorless(bm, y0)


def sq(w, d, y, x=0, z=0):
    return [(x - w / 2, y, z - d / 2), (x + w / 2, y, z - d / 2), (x + w / 2, y, z + d / 2), (x - w / 2, y, z + d / 2)]


def shell(rings, bottom=False):
    """A building's body as a loft of rings, from the ground up; the last ring is the roof."""
    bm = loft(rings)
    return bm if bottom else floorless(bm, rings[0][0][1])


def hip(w, d, h, ridge, fascia=0):
    """A hipped roof on a w by d rectangle, its ridge along z, closed underneath."""
    bm = bmesh.new()
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    lo = [bm.verts.new((sx * w / 2, 0, sz * d / 2)) for sx, sz in corners]
    if fascia:
        up = [bm.verts.new((sx * w / 2, fascia, sz * d / 2)) for sx, sz in corners]
        for i in range(4):
            bm.faces.new((lo[i], lo[(i + 1) % 4], up[(i + 1) % 4], up[i]))
    else:
        up = lo
    bm.faces.new(lo)
    r0, r1 = bm.verts.new((0, h, -ridge / 2)), bm.verts.new((0, h, ridge / 2))
    bm.faces.new((up[0], up[1], r0))
    bm.faces.new((up[1], up[2], r1, r0))
    bm.faces.new((up[2], up[3], r1))
    bm.faces.new((up[3], up[0], r0, r1))
    return outward(bm)


def gable(w, d, h, fascia=0):
    """A gabled roof on a w by d rectangle, its ridge along z."""
    outline = [(-w / 2, 0), (w / 2, 0)] + ([(w / 2, fascia)] if fascia else []) + [(0, h)] + ([(-w / 2, fascia)] if fascia else [])
    return transform(prism(outline, d), at=(0, 0, -d / 2))


def dome(r, h, seg=24, rings=6, y=0, bottom=False):
    """A dome r wide at its foot and h high (closed underneath if asked)."""
    return lathe(([(0, y)] if bottom else []) + [(r * cos(pi / 2 * k / rings), y + h * sin(pi / 2 * k / rings)) for k in range(rings)] + [(0, y + h)], seg)


def half_dome(r, h, seg=12, rings=5, y=0, yaw=0):
    """Half a dome, its open side against a wall: the half on +x, turned by yaw. Closed."""
    bm = lathe([(0, y)] + [(r * cos(pi / 2 * k / rings), y + h * sin(pi / 2 * k / rings)) for k in range(rings)] + [(0, y + h)], seg, arc=pi)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    outward(bm)
    return at(bm, yaw=yaw)


def octagon(r, y0, y1, seg=8, bottom=False, top=True):
    profile = ([(0, y0)] if bottom else []) + [(r, y0), (r, y1)] + ([(0, y1)] if top else [])
    return at(lathe(profile, seg), yaw=pi / seg)


def spire(r, y0, points, seg=4, yaw=pi / 4):
    """A pointed roof: a lathe of seg sides. r values are half-widths (for four sides)."""
    k = 1 / cos(pi / seg)
    return at(lathe([(0, y0)] + [(radius * k, y) for radius, y in points], seg), yaw=yaw)


def arch(w, h, n=4):
    """A round-headed opening, w wide and h high, standing on y = 0."""
    r = w / 2
    return [(-r, 0), (r, 0), (r, h - r)] + [(r * cos(pi * k / n), h - r + r * sin(pi * k / n)) for k in range(1, n)] + [(-r, h - r)]


def opening(outline, depth, x, y, z, yaw=0):
    return at(transform(prism(outline, depth), at=(0, 0, -depth / 2)), x, y, z, yaw)


def pane(w, h, depth, x, y, z, yaw=0):
    return at(box(w, h, depth), x, y, z, yaw)


def recess(solid, cutters, facing, back=1, reveal=0):
    """Cut openings into a solid: the back of each takes slot back, its sides stay slot reveal."""
    out = cut(solid, join(*cutters), slot=TEMP)
    out.normal_update()
    for face in out.faces:
        if face.material_index != TEMP:
            continue
        if facing == 'radial':
            centre = face.calc_center_median()
            out_dir = Vector((centre.x, 0, centre.z))
            along = abs(face.normal.dot(out_dir.normalized())) if out_dir.length > 1e-6 else 0
        else:
            along = abs(face.normal['xyz'.index(facing)])
        face.material_index = back if along > .7 else reveal
    return out


def slots(bm, pick):
    """Give each face the slot pick(face) returns (with face normals up to date)."""
    bm.normal_update()
    for face in bm.faces:
        face.material_index = pick(face)
    return bm


def paint(obj, colors, keep):
    """One material (keep) for the whole model: each face's old material becomes its colour (colors maps material
    names to '#rrggbb'), times the baked occlusion, in the vertex colours."""
    mesh = obj.data
    rgb = [_linear(colors[m.name]) for m in mesh.materials]
    ao = mesh.color_attributes.get('Col')
    shade = [1.0] * len(mesh.vertices)
    if ao and ao.domain == 'POINT':
        flat = [0.0] * (len(mesh.vertices) * 4)
        ao.data.foreach_get('color', flat)
        shade = flat[0::4]
        mesh.color_attributes.remove(ao)
    out = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    values = [0.0] * (len(mesh.loops) * 4)
    for poly in mesh.polygons:
        r, g, b = rgb[poly.material_index]
        for li in poly.loop_indices:
            s = shade[mesh.loops[li].vertex_index]
            values[li * 4:li * 4 + 4] = (r * s, g * s, b * s, 1)
    out.data.foreach_set('color', values)
    mesh.color_attributes.active_color = out
    mesh.color_attributes.render_color_index = mesh.color_attributes.find('Col')
    for poly in mesh.polygons:
        poly.material_index = 0
    mesh.materials.clear()
    mesh.materials.append(keep)
    return obj


def roofless(bm, y):
    """Drop the flat top of a body that a pitched roof covers."""
    return drop(bm, lambda f: f.normal.y > .9 and abs(f.calc_center_median().y - y) < 1e-4)


# ------------------------------------------------------------------ the facade texture

S, CELL = 1024, 256
PAD = 5 / CELL
CELLS = dict(apt_a=(0, 3), apt_b=(1, 3), apt_c=(2, 3), apt_d=(3, 3), stone=(0, 2), wood=(1, 2), small=(2, 2), office=(3, 2),
             glass_a=(0, 1), glass_b=(1, 1), public=(2, 1), shed=(3, 1), side=(0, 0), roof=(1, 0), detail=(2, 0), mansard=(3, 0))
# Parts of the detail cell: (u0, v0, u1, v1).
TANK, SOLAR, METAL, DARK = (0, .5, .5, 1), (.5, .5, 1, 1), (0, 0, .5, .5), (.5, 0, 1, .5)


def make_atlas():
    """Every facade of the kit in one texture, and the same texture with its windows lit (rows from the bottom)."""
    rng = np.random.default_rng(1453)
    col = np.zeros((S, S, 3), np.float32)
    lit = np.zeros((S, S, 3), np.float32)

    def region(cell, u0, v0, u1, v1):
        cx, cy = CELLS[cell]
        x0, x1 = cx * CELL + int(round(u0 * CELL)), cx * CELL + int(round(u1 * CELL))
        y0, y1 = cy * CELL + int(round(v0 * CELL)), cy * CELL + int(round(v1 * CELL))
        return slice(y0, max(y1, y0 + 1)), slice(x0, max(x1, x0 + 1))

    def rect(cell, u0, v0, u1, v1, color, glow=None):
        ys, xs = region(cell, u0, v0, u1, v1)
        col[ys, xs] = color
        if glow is not None:
            lit[ys, xs] = glow

    def noise(n, rounds=3):
        a = rng.random((n, n)).astype(np.float32)
        for _ in range(rounds):
            a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
        return (a - a.mean()) / (a.std() + 1e-6)

    def wall(cell, base, grain=.03, grime=.1):
        ys, xs = region(cell, 0, 0, 1, 1)
        v = np.linspace(0, 1, CELL, dtype=np.float32)[:, None]
        shade = 1 - grime * (1 - v) ** 4 + grain * noise(CELL)
        col[ys, xs] = np.clip(np.array(base, np.float32)[None, None] * shade[..., None], 0, 1)
        lit[ys, xs] = 0

    glass_lo, glass_hi = np.array((.17, .21, .27), np.float32), np.array((.43, .51, .6), np.float32)

    def window(cell, u0, v0, u1, v1, p_lit=.34, frame=(.95, .95, .93), border=.008, cool=.2, shop=False):
        if frame is not None:
            rect(cell, u0 - border, v0 - border, u1 + border, v1 + border, frame)
        ys, xs = region(cell, u0, v0, u1, v1)
        t = np.linspace(0, 1, ys.stop - ys.start, dtype=np.float32)[:, None, None]
        col[ys, xs] = glass_lo + (glass_hi - glass_lo) * t ** 2
        if rng.random() < p_lit:
            k = (.8 + .2 * rng.random()) if shop else (.5 + .5 * rng.random())
            warm = (1.0, .72 + .12 * rng.random(), .4 + .15 * rng.random())
            c = np.array((.7, .82, 1.0) if rng.random() < cool else warm, np.float32) * k
            lit[ys, xs] = c * (.75 + .25 * t)
        else:
            lit[ys, xs] = 0

    def floors_of(ground, floors, top):
        units = ground + (floors - 1) + top
        out = [(0, ground / units)]
        for i in range(1, floors):
            out.append(((ground + i - 1) / units, (ground + i) / units))
        return out, (ground + floors - 1) / units

    awnings = [(.66, .17, .13), (.12, .4, .25), (.14, .29, .52), (.8, .6, .14), (.47, .13, .22), (.9, .9, .88)]

    def facade(cell, floors, bays, base, ground=1.15, top=.3, win=(.42, .52), sill=.26, balcony=0, shops=False,
               shutters=None, arched=False, bands=False, rustic=False, door=True, p_lit=.34, cornice=False):
        wall(cell, base)
        rows, top_v = floors_of(ground, floors, top)
        bw = 1 / bays
        for i, (f0, f1) in enumerate(rows):
            h = f1 - f0
            if i == 0 and rustic:
                for k in range(1, 6):
                    rect(cell, 0, f0 + h * k / 6, 1, f0 + h * k / 6 + .004, tuple(np.array(base) * .78))
            if bands and i > 0:
                rect(cell, 0, f0, 1, f0 + .01, tuple(np.minimum(1, np.array(base) * 1.04)))
                rect(cell, 0, f0 - .004, 1, f0, tuple(np.array(base) * .8))
            for b in range(bays):
                cx = (b + .5) * bw
                if i == 0 and shops:
                    u0, u1 = b * bw + .06 * bw, (b + 1) * bw - .06 * bw
                    window(cell, u0, f0 + .04 * h, u1, f0 + .7 * h, p_lit=.85, frame=(.25, .24, .23), border=.006, cool=.35, shop=True)
                    a = awnings[int(rng.random() * len(awnings))]
                    rect(cell, u0 - .01, f0 + .72 * h, u1 + .01, f0 + .86 * h, a)
                    rect(cell, u0 - .01, f0 + .72 * h, u1 + .01, f0 + .735 * h, tuple(np.array(a) * .6))
                    continue
                if i == 0 and door and b == bays // 2:
                    rect(cell, cx - .3 * bw, f0, cx + .3 * bw, f0 + .78 * h, (.93, .92, .9))
                    rect(cell, cx - .24 * bw, f0, cx + .24 * bw, f0 + .72 * h, (.27, .2, .15), (.9, .7, .4) if rng.random() < .5 else (0, 0, 0))
                    continue
                ww, wh = win[0] * bw, win[1] * h
                v0 = f0 + sill * h
                if balcony and i > 0 and (b % balcony == 0):
                    # A recessed balcony: shade behind, the window, a slab and a railing in front.
                    rect(cell, cx - .46 * bw, f0 + .02 * h, cx + .46 * bw, f0 + .9 * h, tuple(np.array(base) * .62))
                    window(cell, cx - ww * .6, v0 - .08 * h, cx + ww * .6, v0 + wh, p_lit=p_lit, frame=None)
                    rect(cell, cx - .48 * bw, f0, cx + .48 * bw, f0 + .07 * h, tuple(np.minimum(1, np.array(base) * 1.05)))
                    for k in range(3):
                        rect(cell, cx - .46 * bw, f0 + (.12 + .1 * k) * h, cx + .46 * bw, f0 + (.12 + .1 * k) * h + .003, (.3, .3, .32))
                    continue
                window(cell, cx - ww / 2, v0, cx + ww / 2, v0 + wh, p_lit=p_lit)
                if arched:
                    rect(cell, cx - ww / 2 - .012, v0 + wh, cx + ww / 2 + .012, v0 + wh + .025, tuple(np.array(base) * .86))
                    rect(cell, cx - ww / 4, v0 + wh + .008, cx + ww / 4, v0 + wh + .02, tuple(np.minimum(1, np.array(base) * 1.06)))
                if shutters:
                    rect(cell, cx - ww / 2 - ww * .42, v0, cx - ww / 2 - .006, v0 + wh, shutters)
                    rect(cell, cx + ww / 2 + .006, v0, cx + ww / 2 + ww * .42, v0 + wh, shutters)
        # The parapet or cornice along the top.
        if cornice:
            rect(cell, 0, top_v - .02, 1, top_v, tuple(np.array(base) * .7))
            rect(cell, 0, top_v, 1, 1, tuple(np.minimum(1, np.array(base) * 1.05)))
        else:
            rect(cell, 0, top_v, 1, 1, tuple(np.minimum(1, np.array(base) * 1.03)))
        rect(cell, 0, 1 - .012, 1, 1, tuple(np.array(base) * .72))

    cream, warm, white, ochre = (.95, .93, .89), (.94, .9, .84), (.97, .96, .94), (.93, .88, .78)
    facade('apt_a', 5, 4, white, balcony=2, p_lit=.36)
    facade('apt_b', 7, 4, cream, shops=True, balcony=1, ground=1.3, p_lit=.32)
    facade('apt_c', 4, 3, warm, win=(.36, .6), shutters=(.36, .42, .33), sill=.22, p_lit=.38)
    facade('apt_d', 6, 4, cream, balcony=3, p_lit=.34)
    facade('stone', 5, 4, ochre, win=(.36, .62), sill=.2, arched=True, bands=True, rustic=True, cornice=True, ground=1.35, p_lit=.4)
    facade('small', 2, 3, white, win=(.4, .5), ground=1.0, top=.15, p_lit=.4)
    facade('public', 4, 6, (.95, .94, .9), win=(.5, .56), bands=True, ground=1.2, p_lit=.22)
    # The timber house: clapboards, white-framed windows close together, a dark sill board between floors.
    wall('wood', (.92, .9, .86), grain=.02, grime=.06)
    for k in range(60):
        rect('wood', 0, k / 60, 1, k / 60 + .0035, (.8, .78, .74))
    rows, top_v = floors_of(1.7, 3, .1)
    for i, (f0, f1) in enumerate(rows):
        h = f1 - f0
        rect('wood', 0, f0, 1, f0 + .012, (.42, .33, .26))
        for b in range(5 if i else 4):
            n = 5 if i else 4
            cx = (b + .5) / n
            if i == 0 and b == 1:
                rect('wood', cx - .06, f0, cx + .06, f0 + .62 * h, (.33, .23, .16))
                continue
            window('wood', cx - .055, f0 + .22 * h, cx + .055, f0 + .78 * h, p_lit=.4, border=.012)
    for u in (0, .985):
        rect('wood', u, 0, u + .015, 1, (.42, .33, .26))
    # Offices: ribbons of glass between white spandrels.
    wall('office', (.93, .93, .92), grime=.04)
    rows, top_v = floors_of(1.3, 10, .3)
    for i, (f0, f1) in enumerate(rows):
        h = f1 - f0
        if i == 0:
            window('office', .04, f0 + .05 * h, .96, f0 + .85 * h, p_lit=.8, frame=(.4, .4, .42), border=.006, shop=True)
            continue
        on = rng.random() < .45
        ys, xs = region('office', 0, f0 + .3 * h, 1, f0 + .9 * h)
        col[ys, xs] = glass_lo * 1.1 + (glass_hi - glass_lo) * .5
        lit[ys, xs] = np.array((.78, .86, 1.0), np.float32) * (.7 if on else 0)
        for k in range(13):
            rect('office', k / 12 - .003, f0 + .3 * h, k / 12 + .003, f0 + .9 * h, (.55, .58, .6))
    rect('office', 0, top_v, 1, 1, (.9, .9, .9))

    def curtain(cell, floors, cols, tint, fins):
        ys, xs = region(cell, 0, 0, 1, 1)
        v = np.linspace(0, 1, CELL, dtype=np.float32)[:, None, None]
        u = np.linspace(0, 1, CELL, dtype=np.float32)[None, :, None]
        sky = np.clip(.35 + .5 * v + .15 * np.sin(u * 3 + v * 2), 0, 1)
        col[ys, xs] = np.array(tint, np.float32) * (.55 + .45 * sky) + .05 * noise(CELL, 2)[..., None]
        lit[ys, xs] = 0
        for i in range(floors):
            f0 = i / floors
            if rng.random() < .55:
                ys2, xs2 = region(cell, 0, f0, 1, f0 + 1 / floors)
                lit[ys2, xs2] = np.array((.95, .9, .75), np.float32) * (.4 + .4 * rng.random())
            rect(cell, 0, f0, 1, f0 + .0045, (.5, .55, .58))
        for k in range(cols + 1):
            rect(cell, k / cols - .0025, 0, k / cols + .0025, 1, fins)
        rect(cell, 0, 0, 1, 1 / floors * .9, (.3, .32, .34), (.9, .85, .7))

    curtain('glass_a', 24, 8, (.42, .55, .64), (.62, .66, .68))
    curtain('glass_b', 36, 10, (.3, .42, .46), (.78, .8, .8))
    # The shed: corrugated sheet and two roller doors.
    wall('shed', (.78, .8, .8), grime=.12)
    for k in range(64):
        rect('shed', k / 64, 0, k / 64 + .006, 1, (.66, .68, .69))
    for cx in (.28, .72):
        rect('shed', cx - .16, 0, cx + .16, .62, (.56, .58, .58))
        for k in range(14):
            rect('shed', cx - .16, k * .044, cx + .16, k * .044 + .006, (.45, .47, .48))
    rect('shed', 0, .9, 1, 1, (.7, .72, .72))
    for u in (.05, .5, .92):
        window('shed', u - .02, .7, u + .02, .82, p_lit=.5)
    # A party wall: plastered, a few small windows, weather streaks.
    wall('side', (.94, .92, .88), grime=.12)
    for i in range(6):
        for u in (.32, .68):
            if rng.random() < .7:
                window('side', u - .04, .06 + i * .155, u + .04, .06 + i * .155 + .07, p_lit=.3)
    rect('side', 0, .97, 1, 1, (.7, .7, .68))
    # A flat roof: concrete, stains, a darker rim, gravel.
    ys, xs = region('roof', 0, 0, 1, 1)
    col[ys, xs] = np.clip(.58 + .05 * noise(CELL, 2) + .02 * noise(CELL, 0), 0, 1)[..., None] * np.array((1, .99, .97), np.float32)
    rect('roof', 0, 0, 1, .03, (.42, .42, .41))
    rect('roof', 0, .97, 1, 1, (.42, .42, .41))
    rect('roof', 0, 0, .03, 1, (.42, .42, .41))
    rect('roof', .97, 0, 1, 1, (.42, .42, .41))
    lit[ys, xs] = 0
    # The detail cell: a galvanised tank, a solar panel, corrugated metal, a dark vent.
    ys, xs = region('detail', *TANK)
    col[ys, xs] = (.86, .87, .86)
    for k in range(5):
        rect('detail', 0, .5 + k * .1, .5, .5 + k * .1 + .012, (.68, .7, .7))
    ys, xs = region('detail', *SOLAR)
    col[ys, xs] = (.12, .17, .32)
    for k in range(9):
        rect('detail', .5 + k * .0625, .5, .5 + k * .0625 + .004, 1, (.6, .64, .7))
        rect('detail', .5, .5 + k * .0625, 1, .5 + k * .0625 + .004, (.6, .64, .7))
    ys, xs = region('detail', *METAL)
    col[ys, xs] = (.7, .72, .73)
    for k in range(32):
        rect('detail', k / 64, 0, k / 64 + .006, .5, (.55, .57, .58))
    ys, xs = region('detail', *DARK)
    col[ys, xs] = (.24, .25, .27)
    lit[region('detail', 0, 0, 1, 1)] = 0
    # A mansard: zinc-grey slate in seams, three dormer windows.
    wall('mansard', (.42, .45, .5), grain=.04, grime=0)
    for k in range(40):
        rect('mansard', k / 40, 0, k / 40 + .006, 1, (.34, .37, .42))
    for cx in (.2, .5, .8):
        rect('mansard', cx - .085, .2, cx + .085, .72, (.9, .9, .88))
        window('mansard', cx - .06, .25, cx + .06, .62, p_lit=.4, frame=None)
    return col, lit


def atlas_images():
    col, lit = make_atlas()

    def rgba(a):
        out = np.ones((S, S, 4), np.float32)
        out[..., :3] = np.clip(a, 0, 1)
        return out.ravel()
    path = option('--atlas')
    if path:
        both = np.ones((S, 2 * S, 4), np.float32)
        both[..., :3] = np.clip(np.concatenate([col, lit], axis=1), 0, 1)
        sheet = bpy.data.images.new('atlas_sheet', 2 * S, S, alpha=False)
        sheet.pixels.foreach_set(both.ravel())
        sheet.filepath_raw, sheet.file_format = path, 'PNG'
        sheet.save()
        bpy.data.images.remove(sheet)
    return image_from_pixels('CityFacade', S, S, rgba(col)), image_from_pixels('CityFacadeLit', S, S, rgba(lit))


def fold(t):
    """Mirror a texture coordinate back into 0..1 (a parapet above the facade reads the band below its top)."""
    t = abs(t) % 2
    return 2 - t if t > 1 else t


def cell_uv(cell, u, v, sub=(0, 0, 1, 1)):
    cx, cy = CELLS[cell]
    u = sub[0] + (sub[2] - sub[0]) * fold(u)
    v = sub[1] + (sub[3] - sub[1]) * fold(v)
    return ((cx + PAD + u * (1 - 2 * PAD)) / 4, (cy + PAD + v * (1 - 2 * PAD)) / 4)


def facade_uv(bm, front, side=None, roof='roof', H=1.0):
    """Texture a building part from the atlas by where its faces look: front and back, the sides, the roof."""
    side = side or front
    layer = bm.loops.layers.uv.verify()
    bm.normal_update()
    for face in bm.faces:
        n = face.normal
        for loop in face.loops:
            co = loop.vert.co
            if abs(n.y) > .6:
                loop[layer].uv = cell_uv(roof, co.x + .5, .5 - co.z)
            elif abs(n.z) >= abs(n.x):
                loop[layer].uv = cell_uv(front, co.x + .5 if n.z > 0 else .5 - co.x, co.y / H)
            else:
                loop[layer].uv = cell_uv(side, .5 - co.z if n.x > 0 else co.z + .5, co.y / H)
    return bm


def solid_uv(bm, sub, scale=1.0):
    """Texture a small part from a patch of the detail cell, box-projected by its own bounds."""
    layer = bm.loops.layers.uv.verify()
    bm.normal_update()
    lo = [min(v.co[i] for v in bm.verts) for i in range(3)]
    span = max(max(max(v.co[i] for v in bm.verts) - lo[i] for i in range(3)), 1e-6)
    for face in bm.faces:
        n = face.normal
        a, b = (0, 2) if abs(n.y) >= max(abs(n.x), abs(n.z)) else ((2, 1) if abs(n.x) > abs(n.z) else (0, 1))
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = cell_uv('detail', (co[a] - lo[a]) / span * scale, (co[b] - lo[b]) / span * scale, sub)
    return bm


# ------------------------------------------------------------------ materials

M = {}


def materials():
    face, lit = atlas_images()
    atlas = material('CityAtlas', '#ffffff', roughness=.84, texture=face)
    tree = atlas.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    glow = tree.nodes.new('ShaderNodeTexImage')
    glow.image = lit
    tree.links.new(glow.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
    M.update(
        atlas=atlas,
        tiles=material('CityTiles', '#ffffff', roughness=.72),
        leaf=material('CityLeaf', '#ffffff', roughness=.9),
        worship=material('CityWorship', '#ffffff', roughness=.7),
        stone=material('CityStone', '#ece2cc', roughness=.82),
        sophia=material('SophiaWall', '#d9a385', roughness=.85),
        brick=material('CityBrick', '#a65a42', roughness=.85),
        sand=material('CitySand', '#ddc7a0', roughness=.85),
        white=material('CityWhite', '#f4f1ea', roughness=.6),
        lead=material('CityLead', '#8b9ea8', metallic=.35, roughness=.35, coat=.4, coat_roughness=.2),
        slate=material('CitySlate', '#55636e', roughness=.6),
        gold=material('CityGold', '#d8ae4a', metallic=.9, roughness=.3),
        red=material('CityRedRoof', '#b8482f', roughness=.7),
        window=material('CityWindow', '#55687a', roughness=.4),
        door=material('CityDoor', '#5a3a26', roughness=.7),
        lamp=material('CityLamp', '#f2ead8', roughness=.5),
        glow=material('BroadcastGlow', '#e6eaee', roughness=.4),
        concrete=material('CityConcrete', '#c9c6bf', roughness=.85),
        steel=material('BridgeSteel', '#a3afb8', metallic=.55, roughness=.4),
        tarmac=material('Tarmac', '#4b545c', roughness=.85),
        cable=material('BridgeCable', '#c4ccd2', metallic=.4, roughness=.45),
        hull=material('FerryHull', '#f6f3ec', roughness=.45),
        navy=material('FerryNavy', '#22405c', roughness=.5),
        cream=material('FerryCream', '#efe3c4', roughness=.6),
        funnel=material('FerryFunnel', '#e0a52e', roughness=.5),
        wall=material('CityWall', '#ffffff', roughness=.85),
        roof=material('CityRoof', '#ffffff', roughness=.75),
        trunk=material('CityTrunk', '#6b4a2f', roughness=.9),
        train=material('TrainBody', '#f3f3f0', roughness=.35, coat=.5, coat_roughness=.15),
        stripe=material('TrainStripe', '#c8202f', roughness=.4, coat=.5, coat_roughness=.15),
        skirt=material('TrainSkirt', '#3a4048', roughness=.6),
        train_roof=material('TrainRoof', '#9aa1a8', metallic=.3, roughness=.5),
        heritage=material('HeritageRed', '#a3201f', roughness=.4, coat=.6, coat_roughness=.15),
        heritage_cream=material('HeritageCream', '#efe2bf', roughness=.5),
    )


# ------------------------------------------------------------------ buildings (unit models, instanced)

def tank(x, y, z, r=.05, h=.085):
    """A rooftop water tank, its foot a little into the roof (no base: nobody sees it)."""
    return solid_uv(drop(at(cylinder(r, r, h, 6), x, y + h / 2 - .002, z), lambda f: f.normal.y < -.9), TANK)


def solar(x, y, z, yaw=0, w=.2):
    """A rooftop solar water heater: a tilted panel resting on the roof, its tank along the top (two boxes: from the
    board it is a few pixels)."""
    panel = solid_uv(transform(box(w, .008, .13), at=(0, .035, 0), rot=(.55, 0, 0)), SOLAR)
    tank_ = solid_uv(block(w * 1.02, .04, .04, 0, .055, -.06, bottom=True), TANK)
    return at(join(panel, tank_), x, y, z, yaw)


def penthouse(x, y, z, w=.3, h=.11, d=.24):
    """The stair head on a flat roof, with its door."""
    return facade_uv(block(w, h, d, x, y, z), 'side', H=1.0)


def flat_top(front, side, floors_top=1.0, inset=.04, depth=.05, w=1.0, d=1.0, lower=None):
    """A body with a parapet round a flat roof: walls to floors_top, the roof deck depth below its rim."""
    rings = [sq(w, d, 0), sq(w, d, floors_top), sq(w - 2 * inset, d - 2 * inset, floors_top), sq(w - 2 * inset, d - 2 * inset, floors_top - depth)]
    return facade_uv(shell(rings), front, side, H=floors_top)


def building(name, parts, tiles=()):
    asset = Asset(name)
    for part in parts:
        asset.add(part, M['atlas'])
    for part in tiles:
        asset.add(part, M['tiles'])
    return asset.finish(angle=20, ao=.55, ao_reach=.35, uv=True, flat=True)


def apt_a():
    """Five floors of flats with balconies, a flat roof with its stair head and water tanks."""
    return building('Apt_A', [flat_top('apt_a', 'side'), penthouse(.18, .95, -.14), tank(-.22, .95, .14), tank(-.06, .95, .22, .045)])


def apt_b():
    """Seven floors over a row of shops; solar water heaters on the roof."""
    return building('Apt_B', [flat_top('apt_b', 'side'), penthouse(-.2, .95, -.16, .26, .1, .22), solar(.12, .95, .1, 0), solar(.12, .95, -.18, 0),
                              tank(-.24, .95, .2, .04, .07)])


def apt_c():
    """An older block of four floors: a bay window (cumba) over the street, a tiled hip roof, a chimney."""
    H = .78
    body = facade_uv(roofless(shell([sq(1, .88, 0, z=-.06), sq(1, .88, H, z=-.06)]), H), 'apt_c', 'side', H=H)
    bay = facade_uv(drop(block(.56, .44, .12, 0, .32, .44, bottom=True), lambda f: f.normal.z < -.9), 'apt_c', 'apt_c', H=H)
    roof = at(hip(1.06, .98, .22, .5, .025), y=H, z=-.05)
    chimney = facade_uv(block(.08, .2, .09, .26, H + .02, -.22), 'side', H=1)
    return building('Apt_C', [body, bay, chimney], [roof])


def apt_d():
    """Six floors with balconies under a tiled hip roof."""
    H = .84
    body = facade_uv(roofless(shell([sq(1, 1, 0), sq(1, 1, H)]), H), 'apt_d', 'side', H=H)
    roof = at(hip(1.07, 1.07, .16, .42, .022), y=H)
    chimneys = [facade_uv(block(.07, .14, .07, x, H + .02, z), 'side', H=1) for x, z in ((-.28, -.2), (.3, .18))]
    return building('Apt_D', [body] + chimneys, [roof])


def stone_a():
    """A nineteenth-century stone block (Galata, Pera, Kadıköy): rusticated ground floor, a deep cornice, a flat roof."""
    H, c = .9, .035
    rings = [sq(1, 1, 0), sq(1, 1, H - .03), sq(1 + c, 1 + c, H - .015), sq(1 + c, 1 + c, H + .02), sq(.94, .94, H + .02), sq(.94, .94, H - .02)]
    body = facade_uv(shell(rings), 'stone', 'side', H=H + .02)
    return building('Stone_A', [body, penthouse(-.2, H - .02, -.18, .2, .09, .18), tank(.22, H - .02, -.2, .04, .07)])


def stone_b():
    """A stone block with a mansard roof of zinc-grey slate."""
    H = .74
    rings = [sq(1, 1, 0), sq(1, 1, H), sq(1.04, 1.04, H + .015), sq(1.04, 1.04, H + .04), sq(.98, .98, H + .04), sq(.8, .8, .985)]
    body = shell(rings)
    layer = body.loops.layers.uv.verify()
    facade_uv(body, 'stone', 'side', H=H + .04)
    body.normal_update()
    for face in body.faces:
        n = face.normal
        if .2 < n.y < .9:
            # The mansard slopes: the slate cell, along the slope.
            for loop in face.loops:
                co = loop.vert.co
                u = co.x + .5 if abs(n.z) > abs(n.x) else co.z + .5
                loop[layer].uv = cell_uv('mansard', u if (n.z > 0 or n.x < 0) else 1 - u, (co.y - H - .04) / (.985 - H - .04))
    chimney = facade_uv(block(.07, .1, .1, .3, .9, -.1), 'side', H=1)
    return building('Stone_B', [body, chimney])


def house_wood():
    """An Ottoman timber house: its upper floors jut out over the street, under a wide hip roof."""
    g, H = .34, .76
    ground = facade_uv(roofless(shell([sq(.99, .855, 0, z=-.0675), sq(.99, .855, g, z=-.0675)]), g), 'wood', 'wood', H=H)
    upper = facade_uv(roofless(shell([sq(1, 1, g), sq(1, 1, H)], bottom=True), H), 'wood', 'wood', H=H)
    roof = at(hip(1.12, 1.12, .24, .42, .02), y=H)
    chimney = facade_uv(block(.07, .12, .07, -.25, H + .04, -.2), 'side', H=1)
    return building('House_Wood', [ground, upper, chimney], [roof])


def house_small():
    """A small house of two floors under a gabled roof, its gable ends to the sides."""
    H = .6
    body = facade_uv(roofless(shell([sq(1, 1, 0), sq(1, 1, H)]), H), 'small', 'small', H=H)
    roof = at(gable(1.1, 1.0, .4), y=H, yaw=pi / 2)
    gables = facade_uv(drop(roof.copy(), lambda f: abs(f.normal.y) > .1), 'side', 'side', H=1.0)
    drop(roof, lambda f: abs(f.normal.y) <= .1)
    chimney = facade_uv(block(.08, .26, .08, .22, H + .1, -.18), 'side', H=1)
    return building('House_Small', [body, gables, chimney], [roof])


def office_a():
    """An office block of ten floors: ribbon windows, a flat roof with its plant room."""
    body = flat_top('office', 'office', .93, .03, .03)
    plant = solid_uv(block(.42, .06, .3, .05, .9, -.05), DARK)
    return building('Office_A', [body, plant, tank(-.3, .9, .25, .04, .05)])


def tower_a():
    """A glass tower on a podium, its roof rimmed."""
    rings = [sq(1, 1, 0), sq(1, 1, .06), sq(.86, .86, .06), sq(.86, .86, .975), sq(.82, .82, .975), sq(.82, .82, .955)]
    body = facade_uv(shell(rings), 'glass_a', 'glass_a', H=1.0)
    plant = solid_uv(block(.36, .04, .3, 0, .955, 0), DARK)
    return building('Tower_A', [body, plant])


def tower_b():
    """A tall slender tower with cut corners, a crown and a mast."""
    def octo(w, c, y):
        h = w / 2
        return [(-h + c, y, -h), (h - c, y, -h), (h, y, -h + c), (h, y, h - c), (h - c, y, h), (-h + c, y, h), (-h, y, h - c), (-h, y, -h + c)]
    body = facade_uv(shell([octo(1, .2, 0), octo(1, .2, .9), octo(.84, .17, .93), octo(.84, .17, .955), octo(.78, .16, .955), octo(.78, .16, .94)]), 'glass_b', 'glass_b', H=.955)
    mast = solid_uv(block(.035, .06, .035, 0, .94, 0), METAL)
    return building('Tower_B', [body, mast])


def block_large():
    """A school, hospital or public building: four floors in a long regular front, a low hip roof."""
    H = .82
    body = facade_uv(roofless(shell([sq(1, 1, 0), sq(1, 1, H)]), H), 'public', 'public', H=H)
    return building('Block_Large', [body], [at(hip(1.05, 1.05, .18, .55, .02), y=H)])


def shed():
    """A warehouse or workshop: corrugated walls and a curved metal roof."""
    H = .62
    body = facade_uv(roofless(shell([sq(1, 1, 0), sq(1, 1, H)]), H), 'shed', 'shed', H=H)
    arc = [(-.52 + 1.04 * k / 8, .38 * sin(pi * k / 8)) for k in range(9)]
    roof = at(transform(prism([(-.52, 0)] + arc[1:-1] + [(.52, 0)], 1.04), at=(0, 0, -.52)), y=H)
    roof.normal_update()
    layer = roof.loops.layers.uv.verify()
    for face in roof.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = cell_uv('detail', co.x + .5, co.z + .5, METAL) if abs(face.normal.z) < .9 else cell_uv('shed', co.x + .5, co.y / H)
    return building('Shed', [body, roof])


# ------------------------------------------------------------------ trees (unit models, instanced)

LEAF, TRUNK = '#f2f2f2', '#6f5238'


def jitter(bm, amount, seed, keep_bottom=None):
    rng = random.Random(seed)
    for v in bm.verts:
        if keep_bottom is not None and v.co.y <= keep_bottom:
            continue
        v.co.x += rng.uniform(-amount, amount)
        v.co.y += rng.uniform(-amount, amount) * .7
        v.co.z += rng.uniform(-amount, amount)
    return bm


def tree(name, crowns, trunk):
    asset = Asset(name)
    for part in crowns:
        asset.add(part, M['leaf'])
    asset.add(trunk, M['trunk'])
    obj = asset.finish(flat=True, ao=.55, ao_reach=.6)
    return paint(obj, {'CityLeaf': LEAF, 'CityTrunk': TRUNK}, M['leaf'])


def trunk(h, r, lean=0):
    """An open five-sided trunk: its foot is on the ground and its top inside the crown, so neither needs a cap."""
    return transform(lathe([(r, 0), (r * .7, h)], 5), rot=(lean, 0, 0))


def tree_plane():
    """A plane tree: a broad, lumpy crown on a stout trunk."""
    crowns = [jitter(at(ico(.34, 1, scale=(1, .78, 1)), 0, .62, 0), .035, 1),
              jitter(at(ico(.22, 0, scale=(1, .8, 1)), .2, .72, .1), .03, 2),
              jitter(at(ico(.2, 0, scale=(1, .8, 1)), -.18, .55, -.14), .03, 3)]
    return tree('Tree_Plane', crowns, trunk(.42, .055))


def tree_round():
    """A round-headed tree: lime, chestnut, oak."""
    return tree('Tree_Round', [jitter(at(ico(.36, 1, scale=(.95, .85, .95)), 0, .6, 0), .045, 4)], trunk(.38, .045))


def tree_pine():
    """A stone pine: an umbrella of needles high on a bare, leaning trunk."""
    canopy = jitter(at(lathe([(0, -.1), (.3, -.07), (.42, 0), (.36, .08), (0, .13)], 7), 0, .82, .06), .03, 5)
    lump = jitter(at(lathe([(0, -.06), (.22, -.02), (0, .08)], 6), .18, .88, -.1), .02, 6)
    return tree('Tree_Pine', [canopy, lump], trunk(.82, .04, lean=.08))


def tree_cypress():
    """A cypress: the tall dark spindle of every Istanbul cemetery."""
    crown = lathe([(0, .06), (.13, .16), (.15, .4), (.1, .72), (0, 1)], 6)
    rng = random.Random(8)
    for v in crown.verts:
        if abs(v.co.x) + abs(v.co.z) > 1e-6:
            s, turn = 1 + rng.uniform(-.1, .1), v.co.y * 1.8
            x, z = v.co.x * s, v.co.z * s
            v.co.x, v.co.z = x * cos(turn) + z * sin(turn), -x * sin(turn) + z * cos(turn)
    return tree('Tree_Cypress', [crown], trunk(.09, .035))


def shrub():
    """A low shrub or hedge clump."""
    return tree('Shrub', [jitter(at(ico(.5, 0, scale=(1, .62, 1)), 0, .34, 0), .05, 9), jitter(at(ico(.3, 0, scale=(1, .7, 1)), .3, .25, .15), .03, 10)],
                trunk(.14, .05))


# ------------------------------------------------------------------ neighbourhood mosques and churches (unit models)

STONE, LEAD, GLASS, GOLD, TILE, PLASTER, DOOR = '#ebe2cf', '#8d9fa9', '#3c4652', '#d6ad4c', '#b5553a', '#eadcc4', '#5a4030'


WORSHIP = {'CityStone': STONE, 'CityLead': LEAD, 'CityWindow': GLASS, 'CityGold': GOLD, 'CityRedRoof': TILE, 'CityDoor': DOOR}


def worship(name, parts):
    """parts: (part, slot) with slot 1 stone, 2 lead, 3 glass, 4 gold, 5 tiles, 6 door."""
    mats = [None, M['stone'], M['lead'], M['window'], M['gold'], M['red'], M['door']]
    asset = Asset(name)
    for part, slot in parts:
        asset.add(part, mats[slot])
    obj = asset.finish(angle=30, ao=.5, ao_reach=.4, flat=True)
    return paint(obj, WORSHIP, M['worship'])


def minaret_part(x, z, h, r=.07, balcony=.78):
    """A pencil minaret: an octagonal shaft on a wider base, a gallery, a pointed lead cap and its finial."""
    b = balcony * h
    shaft = lathe([(r * 1.3, 0), (r * 1.3, .07 * h), (r, .09 * h), (r, b), (r * 1.5, b), (r * 1.5, b + .03 * h), (r * .85, b + .035 * h), (r * .85, .9 * h)], 6)
    cap = lathe([(r * .85, .9 * h), (r * 1.0, .9 * h), (0, h)], 6)
    sink = .011 * .1 * h / r
    tip = lathe([(.011, h - sink), (.004, h + .05), (0, h + .06)], 4)
    return [(at(shaft, x, 0, z, pi / 6), 1), (at(cap, x, 0, z, pi / 6), 2), (at(tip, x, 0, z), 4)]


def mosque_local(name, minarets):
    """A neighbourhood mosque: a cubic hall under a lead dome on a drum, a portico, one or two minarets."""
    parts = [(block(1, .5, 1, 0, 0, 0), 1), (lathe([(.4, .5), (.4, .6)], 12), 1), (dome(.4, .32, 12, 4, .6), 2),
             (lathe([(0, .92), (.02, .93), (.01, .99), (0, 1.0)], 4), 4),
             (block(.9, .28, .26, 0, 0, .63), 1), (block(.94, .03, .3, 0, .28, .63, bottom=True), 2)]
    drop(parts[-2][0], lambda f: f.normal.y > .9)
    # Windows: two tall ones each side (the drum's small ones would be under a pixel from the board).
    for yaw in (0, pi / 2, pi, 3 * pi / 2):
        for u in (-.22, .22):
            parts.append((at(block(.12, .22, .012, u, .14, .5), yaw=yaw), 3))
    parts.append((block(.16, .2, .012, 0, 0, .76), 6))
    spots = [(-.62, .62)] if minarets == 1 else [(-.62, .62), (.62, .62)]
    for x, z in spots:
        parts += minaret_part(x, z, 2.1)
    return worship(name, parts)


def church_local():
    """A neighbourhood church: a basilica under a tiled roof, an apse, a bell tower over the door."""
    parts = [(block(.62, .46, .9, 0, 0, -.05), 1), (at(gable(.68, .94, .22), y=.46, z=-.05), 5),
             (transform(half_dome(.22, .3, 8, 3, 0, 0), at=(0, 0, -.5), rot=(0, pi / 2, 0)), 1),
             (block(.28, .92, .28, 0, 0, .48), 1), (at(spire(.15, .92, [(.15, .92), (0, 1.14)]), z=.48), 2),
             (block(.012, .12, .012, 0, 1.12, .48), 4), (block(.06, .012, .009, 0, 1.2, .48, bottom=True), 4)]
    for z in (-.3, -.05, .2):
        for side in (-1, 1):
            parts.append((at(block(.012, .16, .08, side * .31, .18, z)), 3))
    parts.append((block(.1, .1, .012, 0, .72, .62), 3))
    parts.append((block(.13, .2, .012, 0, 0, .62), 6))
    return worship('Church_Local', parts)


# ------------------------------------------------------------------ landmarks (one model unit = 100 m)

def landmark(name, parts, angle=35):
    asset = Asset(name)
    for part, mat in parts:
        asset.add(part, M[mat])
    return asset.finish(angle=angle, weighted=True, ao=.45, ao_reach=.08)


def drum(r, y0, y1, seg):
    """An open drum: the wall a dome of the same r and seg sits on, welded to it."""
    return lathe([(r, y0), (r, y1)], seg)


def half_shell(r, h, seg=12, rings=5, y=0, yaw=0, wall=0):
    """A half dome open underneath and on its flat side (which stands against a wall): the half on +x, turned
    by yaw; with wall, a semicircular wall that high under it, of one piece with it."""
    profile = ([(r, y - wall)] if wall else []) + [(r * cos(pi / 2 * k / rings), y + h * sin(pi / 2 * k / rings)) for k in range(rings)] + [(0, y + h)]
    return at(lathe(profile, seg, arc=pi), yaw=yaw)


def pane_row(centres, y, h, w, axis='x', wall=0, depth=.004):
    """Dark window panes standing just proud of a wall: along x on the wall at z = wall, or along z on the wall at
    x = wall (the wall's outside is away from the origin)."""
    o = wall + math.copysign(depth / 2 + .0006, wall)
    k, inward = (2 if axis == 'x' else 0), -math.copysign(1, wall)
    # The back of a pane is against the wall, where nobody sees it.
    return join(*[drop(block(w, h, depth, c, y, o) if axis == 'x' else block(depth, h, w, o, y, c), lambda f: f.normal[k] * inward > .9) for c in centres])


def panes(count, length, y, h, w, axis='x', wall=0, depth=.004):
    """count panes evenly along length."""
    return pane_row([-length / 2 + (i + .5) * length / count for i in range(count)], y, h, w, axis, wall, depth)


def minaret_profile(h=.7, r=.026, balconies=3):
    """An Ottoman pencil minaret, 100 m to the unit: a base, the shaft, up to three galleries; returns the outline
    and the height where the lead cone starts."""
    p = [(r * 1.6, 0), (r * 1.6, .06 * h), (r * 1.3, .085 * h), (r * 1.05, .11 * h)]
    for k in range(balconies):
        y = (.58 + .1 * k) * h
        p += [(r * (1 - .06 * k), y), (r * 1.55, y + .012 * h), (r * 1.55, y + .022 * h), (r * (.95 - .06 * k), y + .028 * h)]
    top = (.58 + .1 * balconies) * h + .04 * h
    p += [(r * .82, top)]
    return p, top


def minaret():
    h, r = .7, .026
    p, top = minaret_profile(h, r)
    parts = [(lathe(p, 12), 'stone'), (lathe([(r * .82, top), (0, top + .15 * h)], 12), 'lead'),
             (lathe([(.003, top + .135 * h), (.006, top + .16 * h), (.002, top + .2 * h), (0, top + .21 * h)], 6), 'gold')]
    return landmark('Minaret', parts)


def mosque_grand():
    """An imperial mosque: the prayer hall under a great dome, four half-domes and corner domes, and the arcaded
    courtyard in front (+z) with its fountain. The minarets stand apart (Minaret)."""
    s = 'stone'
    parts = [(block(.68, .02, 1.14, 0, 0, .22, bottom=True), s), (block(.6, .2, .6, 0, .02, 0), s)]
    for y, h, w in ((.05, .06, .035), (.14, .04, .03)):
        for side in (-1, 1):
            parts.append((panes(5, .5, y, h, w, 'z', side * .3), 'window'))
        parts.append((panes(5, .5, y, h, w, 'x', -.3), 'window'))
    parts.append((panes(5, .5, .14, .04, .03, 'x', .3), 'window'))
    parts.append((block(.3, .08, .3, 0, .22, 0), s))
    for yaw, x, z in ((0, .15, 0), (pi, -.15, 0), (pi / 2, 0, -.15), (-pi / 2, 0, .15)):
        parts.append((at(half_shell(.13, .1, 14, 4, .22, yaw), x, 0, z), 'lead'))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append((at(drum(.04, .22, .27, 10), sx * .24, 0, sz * .24), s))
            parts.append((at(dome(.04, .04, 10, 3, .27), sx * .24, 0, sz * .24), 'lead'))
    parts.append((lathe([(.145, .3), (.145, .345), (0, .345)], 20), s))
    parts.append((radial(lambda i, a: block(.016, .025, .004, 0, .31, .146), 20, pi / 20), 'window'))
    parts.append((dome(.14, .125, 22, 5, .345), 'lead'))
    parts.append((lathe([(.005, .466), (.008, .48), (.003, .5), (0, .51)], 6), 'gold'))
    # The courtyard: arcades on three sides under rows of little domes, the gate, the fountain.
    parts.append((block(.6, .07, .06, 0, .02, .33), s))
    for i in range(5):
        parts.append((at(dome(.028, .025, 8, 2, .09), -.24 + i * .12, 0, .33), 'lead'))
    for side in (-1, 1):
        parts.append((block(.06, .055, .395, side * .27, .02, .5575), s))
        for i in range(4):
            parts.append((at(dome(.025, .022, 8, 2, .075), side * .27, 0, .405 + i * .11), 'lead'))
    parts.append((block(.6, .055, .06, 0, .02, .79), s))
    for i in (0, 1, 3, 4):
        parts.append((at(dome(.025, .022, 8, 2, .075), -.24 + i * .12, 0, .79), 'lead'))
    parts.append((block(.1, .1, .07, 0, .02, .79), s))
    parts.append((panes(1, .1, .02, .06, .05, 'x', .825), 'door'))
    parts.append((at(drum(.04, .02, .05, 8), 0, 0, .56), s))
    parts.append((at(dome(.04, .03, 8, 3, .05), 0, 0, .56), 'lead'))
    return landmark('Mosque_Grand', parts)


def mosque_small():
    """A single-domed mosque by the water (Ortaköy, Mihrimah): a tall hall of big windows under one dome, a portico."""
    s = 'stone'
    parts = [(block(.24, .02, .36, 0, 0, .06, bottom=True), s), (block(.22, .15, .22, 0, .02, 0), s)]
    for side in (-1, 1):
        parts.append((panes(3, .18, .04, .085, .034, 'z', side * .11), 'window'))
        parts.append((panes(2, .14, .13, .03, .03, 'z', side * .11), 'window'))
    parts.append((panes(3, .18, .04, .085, .034, 'x', -.11), 'window'))
    parts.append((drum(.1, .17, .2, 16), s))
    parts.append((radial(lambda i, a: block(.022, .018, .004, 0, .175, .1 * cos(pi / 16) + .0026), 8, pi / 16), 'window'))
    parts.append((dome(.1, .09, 16, 5, .2), 'lead'))
    parts.append((lathe([(.004, .287), (.006, .3), (.002, .315), (0, .32)], 6), 'gold'))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append((at(drum(.022, .17, .21, 8), sx * .1, 0, sz * .1), s))
            parts.append((at(dome(.022, .03, 8, 2, .21), sx * .1, 0, sz * .1), 'lead'))
    parts.append((block(.22, .08, .08, 0, .02, .15), s))
    parts.append((panes(3, .2, .025, .05, .04, 'x', .19), 'door'))
    for i in range(3):
        parts.append((at(dome(.03, .025, 8, 2, .1), -.07 + i * .07, 0, .15), 'lead'))
    return landmark('Mosque_Small', parts)


def sophia():
    """Hagia Sophia: the shallow great dome on its ring of windows, the half-domes east and west, the great
    buttresses north and south, the apse (+x, east), the narthex, its four different minarets and a tomb, all on
    the paving of its precinct."""
    w = 'sophia'
    parts = [(block(1.12, .006, 1.0, -.03, -.002, 0, bottom=True), 'stone'),
             (block(.72, .2, .64, 0, 0, 0), w), (block(.1, .15, .62, -.41, 0, 0), w), (block(.06, .1, .5, -.49, 0, 0), w)]
    parts.append((at(lathe([(.1, 0), (.1, .17)], 10, arc=pi), .36), w))
    parts.append((at(half_shell(.1, .08, 10, 3, .17), .36), 'lead'))
    bays = [-.27, -.22, -.04, 0, .04, .22, .27]
    for side in (-1, 1):
        parts.append((pane_row(bays, .05, .05, .03, 'x', side * .32), 'window'))
        parts.append((pane_row(bays, .12, .04, .028, 'x', side * .32), 'window'))
        parts.append((block(.1, .36, .1, -.13, 0, side * .37), w))
        parts.append((block(.1, .36, .1, .13, 0, side * .37), w))
    parts.append((block(.33, .21, .33, 0, .2, 0), w))
    for side in (-1, 1):
        parts.append((panes(7, .26, .28, .07, .025, 'x', side * .165), 'window'))
    for yaw, x in ((0, .165), (pi, -.165)):
        parts.append((at(half_shell(.16, .17, 16, 5, .2, yaw), x), 'lead'))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append((at(half_dome(.07, .06, 8, 3, .2, math.atan2(-sz, sx)), sx * .25, 0, sz * .1), 'lead'))
    parts.append((lathe([(.165, .41), (.165, .43), (0, .43)], 28), w))
    parts.append((radial(lambda i, a: block(.012, .014, .004, 0, .413, .166), 28, pi / 28), 'window'))
    parts.append((dome(.16, .11, 28, 6, .43), 'lead'))
    parts.append((lathe([(.004, .536), (.006, .55), (.002, .57), (0, .575)], 6), 'gold'))
    # The minarets: the two Sinan built at the west end, the slim white one, the stout one of red brick.
    for x, z, h, r, mat in ((-.5, -.36, .6, .024, 'stone'), (-.5, .36, .6, .024, 'stone'), (.4, -.38, .55, .02, 'stone'), (.38, .4, .5, .03, 'brick')):
        p, top = minaret_profile(h, r, 2 if h > .55 else 1)
        parts.append((at(lathe(p, 10), x, 0, z), mat))
        parts.append((at(lathe([(r * .82, top), (0, top + .14 * h)], 10), x, 0, z), 'lead'))
    parts.append((at(drum(.045, 0, .07, 10), .24, 0, .44), w))
    parts.append((at(dome(.045, .035, 10, 3, .07), .24, 0, .44), 'lead'))
    return landmark('Sophia', parts)


def galata():
    """The Galata Tower: a round stone shaft with slit windows, a gallery of arches under a corbelled balcony, a cone."""
    parts = [(lathe([(.09, 0), (.09, .03), (.082, .045), (.076, .47), (.088, .49), (.092, .505)], 20), 'sand'),
             (lathe([(.092, .505), (.07, .505), (.07, .58)], 20), 'sand'),
             (radial(lambda i, a: block(.026, .045, .006, 0, .515, .07), 12, 0), 'window'),
             (radial(lambda i, a: block(.01, .03, .004, 0, .16, .08), 6, .3), 'window'),
             (radial(lambda i, a: block(.01, .03, .004, 0, .31, .078), 6, .8), 'window'),
             (transform(torus(.09, .004, 20, 4), at=(0, .525, 0), rot=(pi / 2, 0, 0)), 'sand'),
             (lathe([(.078, .575), (.08, .58), (.04, .64), (.008, .68), (0, .685)], 20), 'slate'),
             (lathe([(.004, .68), (.006, .69), (.002, .71), (0, .715)], 6), 'gold')]
    return landmark('Galata', parts)


def maiden():
    """The Maiden's Tower on its islet: the rock and its wall, the low house, the square tower, the lantern."""
    rng = random.Random(2)
    rock = lathe([(0, -.01), (.17, -.01), (.165, .008), (.15, .018), (.13, .022), (0, .022)], 16)
    for v in rock.verts:
        s = 1 + rng.uniform(-.07, .04)
        v.co.x, v.co.z = v.co.x * s * 1.25, v.co.z * s
    quay = transform(lathe([(.135, .022), (.135, .03), (0, .03)], 16), scale=(1.15, 1, .95))
    parts = [(rock, 'sand'), (quay, 'white'), (block(.13, .05, .08, -.02, .03, 0), 'white'),
             (transform(panes(4, .12, .045, .02, .014, 'x', .04), at=(-.02, 0, 0)), 'window'),
             (at(hip(.14, .09, .03, .06, .004), -.02, .08, 0, pi / 2), 'red'),
             (block(.055, .15, .055, .06, .03, 0), 'white')]
    for yaw in (0, pi / 2, pi, -pi / 2):
        parts.append((transform(block(.016, .03, .004, 0, .14, .028), rot=(0, yaw, 0)), 'window'))
        parts[-1] = (at(parts[-1][0], .06), 'window')
    parts += [(block(.075, .008, .075, .06, .18, 0, bottom=True), 'white'), (at(octagon(.022, .188, .215, top=False), .06), 'window'),
              (at(lathe([(.022, .215), (.028, .215), (.026, .22), (.012, .25), (0, .262)], 8), .06, 0, 0, pi / 8), 'lead'),
              (at(lathe([(.003, .26), (.004, .27), (0, .28)], 4), .06), 'gold')]
    return landmark('Maiden', parts)


def station():
    """Haydarpaşa station: a long stone block of four floors under a steep slate roof, round towers with conical
    roofs at the two corners on the sea (+z)."""
    parts = [(roofless(block(.92, .2, .36, 0, 0, 0), .2), 'sand')]
    for side in (-1, 1):
        for y in (.03, .075, .12, .16):
            parts.append((panes(14, .84, y, .028, .03, 'x', side * .18), 'window'))
            parts.append((panes(5, .3, y, .028, .03, 'z', side * .46), 'window'))
    parts.append((at(hip(.38, .94, .13, .62, .01), 0, .2, 0, pi / 2), 'slate'))
    parts.append((floorless(transform(prism([(-.08, 0), (.08, 0), (0, .07)], .03), at=(0, .2, .165)), .2), 'sand'))
    for x in (-.45, .45):
        parts.append((at(lathe([(.07, 0), (.07, .28), (.074, .29), (.074, .3)], 14), x, 0, .17), 'sand'))
        parts.append((at(radial(lambda i, a: block(.02, .03, .004, 0, .21, .071), 7, 0), x, 0, .17), 'window'))
        parts.append((at(lathe([(.074, .3), (.03, .38), (0, .43)], 14), x, 0, .17), 'slate'))
        parts.append((at(lathe([(.003, .415), (.004, .44), (0, .45)], 4), x, 0, .17), 'gold'))
    return landmark('Station', parts)


def broadcast():
    """The Çamlıca tower: a slender flared shaft, the tulip-shaped glass head of its galleries, the mast."""
    shaft = lathe(fillet([(.32, 0), (.2, .07), (.13, .3), (.09, .8), (.075, 1.3), (.085, 1.48)], .02, 2), 16)
    head = lathe([(.085, 1.48), (.125, 1.56), (.14, 1.66), (.135, 1.76), (.105, 1.86)], 16)
    neck = lathe([(.105, 1.86), (.08, 1.93), (.065, 2.2), (.055, 2.26), (0, 2.26)], 16)
    mast = lathe([(.035, 2.26), (.022, 2.9), (.012, 3.55), (0, 3.69)], 8)
    rings = [at(cylinder(r + .006, r + .006, .012, 16), y=y) for r, y in ((.125, 1.56), (.14, 1.66), (.135, 1.76))]
    return landmark('Broadcast', [(shaft, 'white'), (head, 'glow'), (neck, 'white'), (mast, 'slate')] + [(r, 'white') for r in rings])


def palace():
    """Dolmabahçe: a long white palace on the water (+z), the domed ceremonial hall in the middle, pavilions at the
    ends, pilasters and rows of tall windows."""
    L, D, H = 2.9, .66, .2
    n, run = 52, L * .96
    step = run / n
    parts = [(block(L, H, D, 0, 0, 0), 'white')]
    for z in (-1, 1):
        for y in (.03, .1):
            parts.append((panes(n, run, y, .05, .03, 'x', z * D / 2), 'window'))
        parts.append((join(*[block(.012, H, .01, -run / 2 + i * step, 0, z * (D / 2 + .005)) for i in range(1, n)]), 'white'))
    parts.append((block(L + .04, .015, D + .04, 0, H, 0, bottom=True), 'white'))
    parts.append((at(hip(D + .02, L, .07, L - .6, 0), 0, H + .015, 0, pi / 2), 'slate'))
    parts.append((block(.7, .34, .8, 0, 0, 0), 'white'))
    for z in (-1, 1):
        parts.append((panes(8, .62, .04, .1, .045, 'x', z * .4), 'window'))
        parts.append((panes(8, .62, .2, .08, .045, 'x', z * .4), 'window'))
    parts.append((block(.72, .02, .82, 0, .34, 0, bottom=True), 'white'))
    parts.append((drum(.17, .36, .4, 20), 'white'))
    parts.append((dome(.17, .12, 20, 5, .4), 'lead'))
    parts.append((lathe([(.004, .51), (.006, .53), (0, .55)], 6), 'gold'))
    for x in (-1, 1):
        parts.append((block(.36, .26, .76, x * (L / 2 - .17), 0, 0), 'white'))
        parts.append((at(hip(.38, .78, .06, .3, 0), x * (L / 2 - .17), .26, 0), 'slate'))
    return landmark('Palace', parts)


def lighthouse():
    """A lighthouse: a white tower with a red band, its gallery, the lantern and a red cap, of one piece."""
    parts = [(lathe([(.032, 0), (.032, .02)], 12), 'stone'), (lathe([(.032, .02), (.023, .03), (.0196, .12)], 12), 'white'),
             (lathe([(.0196, .12), (.0185, .15)], 12), 'red'), (lathe([(.0185, .15), (.017, .19), (.03, .195), (.03, .2), (.016, .2)], 12), 'white'),
             (lathe([(.016, .2), (.016, .235)], 12), 'beacon'), (lathe([(.016, .235), (.021, .235), (.008, .26), (0, .27)], 12), 'red')]
    return landmark('Lighthouse', parts)


def keep():
    """The Tower of Justice at Topkapı: a square stone tower, its windowed upper storey, a pointed lead roof."""
    parts = [(block(.08, .22, .08, 0, 0, 0), 'stone'), (block(.074, .1, .074, 0, .22, 0), 'stone')]
    for yaw in (0, pi / 2, pi, -pi / 2):
        parts.append((at(panes(3, .06, .24, .05, .012, 'x', .037), yaw=yaw), 'window'))
    parts.append((block(.09, .01, .09, 0, .32, 0, bottom=True), 'stone'))
    parts.append((spire(.045, .33, [(.045, .33), (0, .44)], 8, pi / 8), 'lead'))
    parts.append((lathe([(.003, .437), (.004, .45), (0, .46)], 4), 'gold'))
    return landmark('Keep', parts)


def ferry():
    """A Bosphorus ferry (about 70 m): white hull with a navy waterline, the long saloon, the upper deck, a
    wheelhouse at each end (the boats run both ways) and the yellow funnel."""
    stations = spline([(-.36, .02), (-.34, .045), (-.28, .062), (-.12, .07), (.12, .07), (.28, .062), (.34, .045), (.36, .02)], 2)
    deck_at = lambda z: .05 + .012 * (z / .36) ** 2
    rings = [[(-b, deck_at(z), z), (-b * .97, .018, z), (-b * .8, -.012, z), (b * .8, -.012, z), (b * .97, .018, z), (b, deck_at(z), z)] for z, b in stations]
    hull = loft(rings)
    for face in hull.faces:
        face.material_index = 1 if face.calc_center_median().y < .02 and len(face.verts) == 4 else 0
    asset = Asset('CityFerry')
    asset.add_slots(hull, [M['hull'], M['navy']])
    asset.add(block(.12, .028, .54, 0, .05, 0), M['cream'])
    for side in (-1, 1):
        asset.add(panes(18, .5, .058, .012, .02, 'z', side * .06), M['window'])
        asset.add(panes(12, .36, .09, .01, .02, 'z', side * .048), M['window'])
    asset.add(block(.135, .004, .58, 0, .078, 0, bottom=True), M['hull'])
    asset.add(block(.096, .022, .4, 0, .082, 0), M['cream'])
    asset.add(block(.108, .004, .44, 0, .104, 0, bottom=True), M['hull'])
    for z in (-1, 1):
        asset.add(block(.07, .022, .05, 0, .108, z * .17), M['hull'])
        asset.add(panes(3, .06, .114, .01, .016, 'x', z * .195), M['window'])
    asset.add(transform(lathe([(.02, 0), (.018, .045)], 12), at=(0, .108, 0), scale=(.8, 1, 1)), M['funnel'])
    asset.add(transform(lathe([(.0185, .045), (.0185, .062), (0, .062)], 12), at=(0, .108, 0), scale=(.8, 1, 1)), M['navy'])
    return asset.finish(angle=35, weighted=True, ao=.4, ao_reach=.05)


# ------------------------------------------------------------------ trains and street lamps (100 m units, +z ahead)

def rail_section(w, floor, skirt, belt, sill, head, eaves, roof):
    """A railcar's outline from its floor on the left, over the roof and down to the right, with a corner at each
    height where its paint changes: the skirt, the stripe (belt), the window band (sill to head)."""
    left = [(-w * .94, floor), (-w, skirt), (-w, belt), (-w, sill), (-w, head), (-w, eaves), (-w * .78, eaves + (roof - eaves) * .72), (-w * .36, roof)]
    return left + [(-x, y) for x, y in reversed(left)]


def railcar(name, length, sect, nose=0, bands=None, extra=(), ends=.9, cap=0):
    """A railcar along z, standing on the rails at y = 0: a lofted body of its outline, its paint in bands by height
    (bands: [(top, material)], the last up to the roof), windows in the band from sill to head. With a nose, the
    +z end slopes back to a windscreen; otherwise both ends are slightly drawn in, as cars are at their gangways.
    The flat ends take band cap's paint (the dark of a gangway unless asked)."""
    w, floor, skirt, belt, sill, head, eaves, roof = sect
    outline = rail_section(*sect)
    def ring(z, sx=1, squash=1):
        return [(x * sx, y if y <= sill else sill + (y - sill) * squash, z) for x, y in outline]
    half = length / 2
    if nose:
        rings = [ring(-half, ends), ring(-half + .004), ring(half - nose), ring(half - nose * .18, .92, .62), ring(half, .86, .5)]
    else:
        rings = [ring(-half, ends), ring(-half + .004), ring(half - .004), ring(half, ends)]
    body = loft(rings)
    mats = [m for _, m in bands] + [M['window'], M['train_roof']]
    win, top = len(bands), len(bands) + 1
    for face in body.faces:
        c = face.calc_center_median()
        if abs(face.normal.z) > .7 and len(face.verts) > 4:
            face.material_index = [i for i, (y, _) in enumerate(bands) if y > belt][0] if nose and c.z > 0 else cap
            continue
        if c.y > eaves + (roof - eaves) * .5:
            face.material_index = top
        elif sill < c.y < head or (nose and c.z > half - nose and sill < c.y < roof):
            face.material_index = win
        else:
            face.material_index = next((i for i, (y, _) in enumerate(bands) if c.y < y), len(bands) - 1)
    asset = Asset(name)
    asset.add_slots(body, mats)
    for part, mat in extra:
        asset.add(part, mat)
    return asset.finish(angle=35, weighted=True, ao=.45, ao_reach=.02)


COMMUTER = (.0145, .0055, .011, .0145, .018, .0285, .033, .039)
TRAM = (.0132, .003, .0065, .0095, .0115, .027, .0295, .0335)
HERITAGE = (.011, .006, .0095, .016, .019, .0285, .031, .0345)


def bogies(length, sect, inset=.035):
    """Two dark bogies under the floor, their tops a little into it."""
    return [(block(.022, sect[1] + .0005, .028, 0, 0, z), M['skirt']) for z in (-length / 2 + inset, length / 2 - inset)]


def roof_kit(length, sect, units=2):
    """Air-conditioning boxes along the roof, a little into it."""
    return [(block(.016, .004, .03, 0, sect[7] - .0015, z), M['train_roof']) for z in [(-length / 2 + (i + .5) * length / units) * .7 for i in range(units)]]


def bar(p, q, t=.0012):
    """A square bar from p to q, both (x, y, z) with the same x."""
    (x, y0, z0), (_, y1, z1) = p, q
    length = math.hypot(y1 - y0, z1 - z0)
    return transform(box(t, t, length), at=(x, (y0 + y1) / 2, (z0 + z1) / 2), rot=(math.atan2(-(y1 - y0), z1 - z0), 0, 0))


def pantograph(sect, z):
    """A pantograph folded on the roof: its base, two arms side by side crossing up to the collector, which also
    rests on a slim post."""
    y = sect[7] - .001
    arms = [bar((s * .0013, y + .0015, z + s * .006), (s * .0013, y + .0074, z - s * .001)) for s in (-1, 1)]
    # The collector and its post are one T-shaped piece.
    tee = prism([(-.0006, 0), (.0006, 0), (.0006, .0053), (.007, .0053), (.007, .0073), (-.007, .0073), (-.007, .0053), (-.0006, .0053)], .005)
    return [(block(.012, .0025, .014, 0, y, z), M['skirt']), (join(*arms), M['skirt']), (transform(tee, at=(0, y + .0015, z - .0025)), M['skirt'])]


def train_cab():
    """A commuter train's driving car (about 22 m), white with a red stripe, nose toward +z."""
    L = .22
    return railcar('Train_Cab', L, COMMUTER, nose=.03, bands=[(COMMUTER[2], M['skirt']), (COMMUTER[3], M['stripe']), (1, M['train'])],
                   extra=bogies(L, COMMUTER) + roof_kit(L, COMMUTER) + pantograph(COMMUTER, -.04))


def train_car():
    """A commuter train's middle car."""
    L = .22
    return railcar('Train_Car', L, COMMUTER, bands=[(COMMUTER[2], M['skirt']), (COMMUTER[3], M['stripe']), (1, M['train'])],
                   extra=bogies(L, COMMUTER) + roof_kit(L, COMMUTER, 3))


def tram_cab():
    """A low-floor tram's driving module (about 8 m): a rounded nose and a big windscreen, red skirt band."""
    L = .08
    return railcar('Tram_Cab', L, TRAM, nose=.022, bands=[(TRAM[2], M['skirt']), (TRAM[3], M['stripe']), (1, M['train'])],
                   extra=roof_kit(L, TRAM, 1) + bogies(L, TRAM, .022))


def tram_mid():
    """A low-floor tram's middle module, with the pantograph."""
    L = .06
    return railcar('Tram_Mid', L, TRAM, bands=[(TRAM[2], M['skirt']), (TRAM[3], M['stripe']), (1, M['train'])],
                   extra=pantograph(TRAM, 0) + [(block(.02, TRAM[1] + .0005, .022, 0, 0, 0), M['skirt'])])


def tram_heritage():
    """A nostalgic tramcar (about 10 m) of İstiklal and Moda: red below, a cream band over the windows, a raised
    clerestory along the roof, the trolley pole on top."""
    L = .1
    s = HERITAGE
    clerestory = block(.011, .003, .07, 0, s[7] - .0012, 0)
    pole = transform(box(.0012, .0012, .045), at=(0, s[7] + .011, -.006), rot=(-.45, 0, 0))
    return railcar('Tram_Heritage', L, s, bands=[(s[2], M['skirt']), (s[4], M['heritage']), (1, M['heritage_cream'])], ends=.82, cap=1,
                   extra=bogies(L, s, .028) + [(clerestory, M['heritage_cream']), (pole, M['skirt']),
                                               (block(.006, .0025, .006, 0, s[7] + .0013, -.024), M['skirt'])])


def street_lamp(name, arms):
    """A street lamp about 10 m tall: a slim mast, one arm over the road or two over both carriageways, and the
    lamp heads that light up at night."""
    asset = Asset(name)
    asset.add(lathe([(.0011, 0), (.0007, .1)], 4), M['steel'])
    reach = .018
    asset.add(block(.0012, .0012, reach * len(arms), 0, .0994, reach / 2 if len(arms) == 1 else 0), M['steel'])
    for side in arms:
        asset.add(block(.005, .0038, .01, 0, .098, side * .019, bottom=True), M['lamp'])
    return asset.finish(angle=40, ao=0)


# ------------------------------------------------------------------ bridges (board units, real lengths)

def map_data():
    path = os.path.join(HERE, '..', 'assets', 'map', 'istanbul.js')
    text = open(path, encoding='utf-8').read()
    body = text[text.index('export default ') + len('export default '):].strip().rstrip(';')
    return json.loads(body)


UNIT = 100 * METRE   # board units in one model unit (100 m)


def m(v):
    """v metres in model units."""
    return v / 100


def bridge_asset(name, parts):
    asset = Asset(name)
    for part, mat in parts:
        asset.add(part, M[mat])
    return asset.finish(angle=35, ao=.35, ao_reach=.02)


def deck(L, y, w, t, top='tarmac', under='steel'):
    """A deck along x from 0 to L, its surface at y: the top tarmac, the rest steel (or concrete)."""
    part = block(L, t, w, L / 2, y - t, 0, bottom=True)
    tops = drop(part.copy(), lambda f: f.normal.y < .9)
    drop(part, lambda f: f.normal.y >= .9)
    return [(tops, top), (part, under)]


def railings(L, y, w, lamp_every=None):
    inset = m(.6) * WIDE / 2 + m(.5)
    out = [(join(*[block(L, m(1.4) * HEIGHT, m(.6) * WIDE, L / 2, y, side * (w / 2 - inset)) for side in (-1, 1)]), 'steel')]
    if lamp_every:
        n = max(2, int(L / lamp_every))
        spots = [((i + .5) * L / n, side * (w / 2 - m(1.4) * WIDE)) for i in range(n) for side in (-1, 1)]
        out.append((join(*[block(m(.5) * WIDE, m(10.4) * HEIGHT, m(.5) * WIDE, x, y, z) for x, z in spots]), 'steel'))
        out.append((join(*[block(m(1.6) * WIDE, m(.8) * HEIGHT, m(1.6) * WIDE, x, y + m(10) * HEIGHT, z, bottom=True) for x, z in spots]), 'lamp'))
    return out


def piers(L, y, w, spacing, size, mat='concrete', pair=True):
    n = max(1, int(L / spacing))
    cols = []
    for i in range(n + 1):
        x = min(L - size / 2, max(size / 2, i * L / n))
        for z in ((-w * .3, w * .3) if pair else (0,)):
            cols.append(block(size, y, size * (1 if pair else 2.4), x, 0, z))
    return [(join(*cols), mat)]


def bridge_july15(L, w):
    """The 15 July Martyrs Bridge: a suspension bridge, its towers 1,074 m apart and 165 m high, the deck 64 m
    above the strait, the main cables and hangers, and the anchorages under the deck's ends, where the cables come
    down past the deck's edges (the road runs on over them to the approach roads)."""
    y, top, span = m(64) * HEIGHT, m(165) * HEIGHT, m(1074)
    t0, t1 = L / 2 - span / 2, L / 2 + span / 2
    if t0 < L * .08:
        t0, t1 = L * .14, L * .86
    t = m(3) * HEIGHT
    leg = m(7) * WIDE
    zz = w / 2 + leg * .3
    r = m(.9) * WIDE
    parts = deck(L, y, 2 * (zz + r), t) + railings(L, y, w, lamp_every=L / 30)
    for x in (t0, t1):
        for z in (-1, 1):
            parts.append((block(leg, top, leg, x, 0, z * zz), 'steel'))
        for yy in (y - m(6) * HEIGHT, top * .6, top - m(6) * HEIGHT):
            parts.append((block(leg * .8, m(5) * HEIGHT, 2 * zz + leg * 1.2, x, yy, 0, bottom=True), 'steel'))
        parts.append((block(leg * 2.4, m(4) * HEIGHT, 2 * zz + leg * 2.4, x, 0, 0), 'concrete'))
    anchor = y - t / 2
    for x in (m(20), L - m(20)):
        for z in (-1, 1):
            parts.append((block(m(34), anchor, m(14) * WIDE, x, 0, z * zz), 'concrete'))
    low = y + m(3) * HEIGHT
    sag = lambda x: low + (top - low) * ((x - (t0 + t1) / 2) / ((t1 - t0) / 2)) ** 2
    hangers = []
    for z in (-1, 1):
        main = [(t0 + (t1 - t0) * k / 30, sag(t0 + (t1 - t0) * k / 30), z * zz) for k in range(31)]
        for path in (main, [(m(20), anchor, z * zz), (t0, top, z * zz)], [(t1, top, z * zz), (L - m(20), anchor, z * zz)]):
            parts.append((tube(path, r, 4), 'cable'))
        for k in range(1, 34):
            x = t0 + (t1 - t0) * k / 34
            hangers.append(block(m(.5) * WIDE, sag(x) - y, m(.5) * WIDE, x, y, z * zz))
    parts.append((join(*hangers), 'steel'))
    return parts


def bridge_galata(L, w):
    """The Galata Bridge: a low bascule bridge on many piers, its lower level of restaurants lit at night, the tram
    in the middle, four small towers at the lifting span."""
    y, t = m(9) * HEIGHT, m(1.5) * HEIGHT
    parts = deck(L, y, w, t)
    base = m(1) * HEIGHT
    parts.append((block(L, y - t - base, w * .82, L / 2, base, 0, bottom=True), 'concrete'))
    for side in (-1, 1):
        parts.append((at(panes(40, L * .86, m(2.2) * HEIGHT, m(3.6) * HEIGHT, L * .86 / 40 * .7, 'x', side * w * .41), L / 2), 'window'))
        parts.append((block(L, m(.4) * HEIGHT, m(3) * WIDE, L / 2, y, side * m(2.5) * WIDE), 'steel'))
    parts += piers(L, base, w, L / 26, m(4) * WIDE)
    parts += railings(L, y, w, lamp_every=L / 14)
    for x in (L / 2 - m(40), L / 2 + m(40)):
        for z in (-1, 1):
            zc = z * (w / 2 - m(4.5) * WIDE)
            parts.append((block(m(6) * WIDE, m(14) * HEIGHT, m(6) * WIDE, x, y, zc), 'white'))
            parts.append((at(spire(m(3.4) * WIDE, y + m(14) * HEIGHT, [(m(3.4) * WIDE, y + m(14) * HEIGHT), (0, y + m(19) * HEIGHT)]), x, 0, zc), 'lead'))
    return parts


def bridge_ataturk(L, w):
    """The Atatürk (Unkapanı) Bridge: a low steel girder bridge on paired piers."""
    y, t, g = m(8) * HEIGHT, m(2.5) * HEIGHT, m(2.4) * HEIGHT
    parts = deck(L, y, w, t)
    for side in (-1, 1):
        parts.append((block(L, g, m(1) * WIDE, L / 2, y - t - g, side * w * .3, bottom=True), 'steel'))
    parts += piers(L, y - t - g, w, L / 9, m(3) * WIDE)
    parts += railings(L, y, w, lamp_every=L / 10)
    return parts


def bridge_metro(L, w):
    """The Golden Horn Metro Bridge: a slim deck on piers over the land, and over the water two white pylons
    with fans of stay cables."""
    y, t = m(13) * HEIGHT, m(2) * HEIGHT
    parts = deck(L, y, w, t, top='steel', under='white')
    parts += piers(L, y - t, w, L / 18, m(2.6) * WIDE, mat='white', pair=False)
    parts += railings(L, y, w)
    top = y + m(65) * HEIGHT
    stays = []
    for x in (L / 2 - m(90), L / 2 + m(90)):
        parts.append((block(m(3.4) * WIDE, top, m(5) * WIDE, x, 0, 0), 'white'))
        for k in (1, 2, 3, 4, 5):
            for d in (-1, 1):
                stays.append(tube([(x, top - k * m(3) * HEIGHT, 0), (x + d * k * m(17), y, 0)], m(.4) * WIDE, 3))
    parts.append((join(*stays), 'cable'))
    return parts


def bridge_halic(L, w):
    """The Haliç Bridge: a motorway on a concrete box girder high over the head of the Golden Horn."""
    y, t = m(22) * HEIGHT, m(4) * HEIGHT
    parts = deck(L, y, w, t, under='concrete')
    parts += piers(L, y - t, w, L / 11, m(4) * WIDE)
    parts += railings(L, y, w, lamp_every=L / 18)
    return parts


BRIDGES = {'Bridge_July15': bridge_july15, 'Bridge_Galata': bridge_galata, 'Bridge_Ataturk': bridge_ataturk, 'Bridge_Metro': bridge_metro, 'Bridge_Halic': bridge_halic}


def bridges():
    for spec in map_data().get('bridges', []):
        if not wanted(spec['model']):
            continue
        (ax, az), (bx, bz) = spec['a'], spec['b']
        length = ((bx - ax) ** 2 + (bz - az) ** 2) ** .5
        bridge_asset(spec['model'], BRIDGES[spec['model']](length / UNIT, spec['width'] / UNIT))


# ------------------------------------------------------------------ the window view's simpler kit (outside.js)

def walls_a():
    asset = Asset('CityWalls_A')
    body = at(box(1, 1, 1), y=.5)
    body = recess(body, [pane(.2, .32, .1, .2, .56, .5)] + [pane(.18, .32, .1, x, .56, -.5) for x in (-.3, 0, .3)], 'z')
    body = recess(body, [pane(.1, .32, .2, side * .5, .56, z) for side in (-1, 1) for z in (-.22, .22)], 'x')
    body = recess(body, [pane(.2, .6, .1, -.22, .25, .5)], 'z', back=2)
    asset.add_slots(body, [M['wall'], M['window'], M['door']])
    return asset.finish(angle=30)


def walls_b():
    asset = Asset('CityWalls_B')
    body = cut(at(box(1, 1, .86), y=.5, z=-.07), at(box(.64, .54, .3), y=.73, z=.35), 'UNION')
    body = recess(body, [pane(.18, .3, .1, x, .74, .5) for x in (-.15, .15)] + [pane(.18, .26, .1, .13, .27, .36)]
                  + [pane(.2, .3, .1, x, .58, -.5) for x in (-.22, .22)], 'z')
    body = recess(body, [pane(.1, .3, .22, side * .5, .58, -.1) for side in (-1, 1)], 'x')
    body = recess(body, [pane(.18, .56, .1, -.12, .2, .36)], 'z', back=2)
    asset.add_slots(body, [M['wall'], M['window'], M['door']])
    for x in (-.28, .28):
        bracket = transform(prism([(0, -.17), (.15, 0), (0, 0)], .06), at=(0, 0, -.03))
        asset.add(transform(bracket, at=(x, .47, .35), rot=(0, -pi / 2, 0)), M['door'])
    return asset.finish(angle=30)


def walls_c():
    asset = Asset('CityWalls_C')
    body = at(box(1, 1, 1), y=.5)
    front = [pane(.2, .26, .1, .22, .26, .5)] + [pane(.2, .26, .1, x, .72, .5) for x in (-.22, .22)]
    rear = [pane(.2, .26, .1, x, y, -.5) for x in (-.22, .22) for y in (.26, .72)]
    body = recess(body, front + rear, 'z')
    body = recess(body, [pane(.1, .26, .22, side * .5, y, 0) for side in (-1, 1) for y in (.26, .72)], 'x')
    body = recess(body, [pane(.2, .5, .1, -.22, .2, .5)], 'z', back=2)
    asset.add_slots(body, [M['wall'], M['window'], M['door']])
    return asset.finish(angle=30)


def old_chimney(asset, x, z, y0, y1, w=.13, d=.15):
    asset.add(at(box(w, y1 - y0, d), x, (y0 + y1) / 2, z), M['stone'])


def roof_gable():
    asset = Asset('CityRoof_Gable')
    asset.add(transform(prism([(-.5, 0), (.5, 0), (.5, .1), (0, .86), (-.5, .1)], 1), at=(0, 0, -.5)), M['roof'])
    asset.add(at(box(.09, .06, .96), y=.85), M['roof'])
    old_chimney(asset, .22, -.2, .45, 1)
    return asset.finish(angle=30)


def roof_hip():
    asset = Asset('CityRoof_Hip')
    asset.add(hip(1, 1, .86, .46, .1), M['roof'])
    asset.add(at(box(.09, .06, .5), y=.85), M['roof'])
    old_chimney(asset, -.2, .1, .45, 1)
    return asset.finish(angle=30)


def old_cypress():
    asset = Asset('Cypress')
    rng = random.Random(4)
    crown = lathe([(0, .1), (.3, .13), (.44, .26), (.47, .4), (.4, .6), (.26, .79), (.11, .93), (0, 1)], 7)
    for vert in crown.verts:
        if abs(vert.co.x) + abs(vert.co.z) > 1e-6:
            swell, turn = 1 + rng.uniform(-.08, .08), vert.co.y * 2.4
            x, z = vert.co.x * swell, vert.co.z * swell
            vert.co.x, vert.co.z = x * cos(turn) + z * sin(turn), -x * sin(turn) + z * cos(turn)
            vert.co.y += rng.uniform(-.015, .015)
    asset.add(crown, M['leaf'])
    asset.add(lathe([(0, 0), (.07, 0), (.06, .15), (0, .15)], 5), M['trunk'])
    return asset.finish(flat=True)


def old_round_tree():
    asset = Asset('RoundTree')
    rng = random.Random(9)
    crown = at(ico(.5, 2, scale=(.96, .7, .96)), y=.64)
    for vert in crown.verts:
        swell = 1 + rng.uniform(-.09, .06)
        vert.co.x, vert.co.z, vert.co.y = vert.co.x * swell, vert.co.z * swell, .64 + (vert.co.y - .64) * swell
    asset.add(crown, M['leaf'])
    asset.add(at(ico(.27, 1, scale=(1, .85, 1)), .2, .74, .12), M['leaf'])
    asset.add(at(ico(.25, 1, scale=(1, .85, 1)), -.2, .56, -.18), M['leaf'])
    asset.add(lathe([(0, 0), (.075, 0), (.06, .36), (0, .36)], 5), M['trunk'])
    return asset.finish(flat=True)


# ------------------------------------------------------------------ build

materials()
M['beacon'] = material('LighthouseLamp', '#fff4d0', roughness=.3)
BUILD = [
    ('Apt_A', apt_a), ('Apt_B', apt_b), ('Apt_C', apt_c), ('Apt_D', apt_d), ('Stone_A', stone_a), ('Stone_B', stone_b),
    ('House_Wood', house_wood), ('House_Small', house_small), ('Office_A', office_a), ('Tower_A', tower_a), ('Tower_B', tower_b),
    ('Block_Large', block_large), ('Shed', shed),
    ('Tree_Plane', tree_plane), ('Tree_Round', tree_round), ('Tree_Pine', tree_pine), ('Tree_Cypress', tree_cypress), ('Shrub', shrub),
    ('Mosque_Local', lambda: mosque_local('Mosque_Local', 1)), ('Mosque_Local2', lambda: mosque_local('Mosque_Local2', 2)), ('Church_Local', church_local),
    ('Minaret', minaret), ('Mosque_Grand', mosque_grand), ('Mosque_Small', mosque_small), ('Sophia', sophia), ('Galata', galata), ('Maiden', maiden),
    ('Station', station), ('Broadcast', broadcast), ('Palace', palace), ('Lighthouse', lighthouse), ('Keep', keep), ('CityFerry', ferry),
    ('Train_Cab', train_cab), ('Train_Car', train_car), ('Tram_Cab', tram_cab), ('Tram_Mid', tram_mid), ('Tram_Heritage', tram_heritage),
    ('Lamp_Single', lambda: street_lamp('Lamp_Single', (1,))), ('Lamp_Double', lambda: street_lamp('Lamp_Double', (-1, 1))),
    ('CityWalls_A', walls_a), ('CityWalls_B', walls_b), ('CityWalls_C', walls_c), ('CityRoof_Gable', roof_gable), ('CityRoof_Hip', roof_hip),
    ('Cypress', old_cypress), ('RoundTree', old_round_tree),
]
for name, build in BUILD:
    if wanted(name):
        build()
bridges()

for obj in ASSETS:
    print('MODEL %-16s %6d tris  %s' % (obj.name, len(obj.data.loop_triangles), tuple(round(v, 3) for v in obj.dimensions)))
failures = review()
if failures:
    print('QA FAILED:', ', '.join(failures))
if not ONLY:
    export('city.glb')
