"""Build assets/models/room.glb: the table, the chairs and the furniture of the sitting room.

  blender --background --factory-startup --python tools/build_room.py -- [--qa <dir>] [--shots <dir>] [--only <name>]

Everything is in the game's frame (y up, +z is the front of a piece, 1 unit is about 4 cm). Pivots:
- Table, PendantLamp: the centre of the table top (the floor is at y = -18).
- Chair: as the game's chair(): x = z = 0 under the seat, y = 0 at table-top level, back toward -z.
- StandingLamp, Sideboard, Bookcase, Plant: the middle of the footprint, on the floor.
- PictureFrame: its centre, back face at z = 0.
- Book_A/B/C: unit books (x thickness, y height, z depth, spine at +z) for instancing.
- WindowUnit: the middle of the opening's bottom edge on the wall plane; the room is on +z.
- WallPanel: one 12.4-wide bay of wainscot, floor at y = 0, wall plane z = 0, facing +z.
- Door: like WindowUnit, the middle of the opening's bottom edge on the wall plane, the room on +z. The opening
  is DOOR_W by DOOR_H; the casing reaches 2 beyond it, the cornice 3 beyond.
- Painting_Large/Medium/Portrait/Small: framed pictures (PAINTINGS gives each picture's size), origin at the
  picture's centre, back of the frame on z = 0. The picture face is material Canvas, texture coordinates 0..1.
- CoffeeCorner: cabinet, marble top, Iznik tiles and the shelf with its hooks (HOOKS), origin on the floor at the
  middle of the footprint, the wall at z = -5, the front +z. The counter top is at y = 22.55.
- Cezve, CoffeeGrinder, CoffeeTin, SandStove (sand at SAND_Y), WallSconce, CoatStand: origin under the middle
  (the sconce's on the wall); the cezve's handle points to -z, its spout to +x.
Materials the game replaces or tints: TableWood, Cushion, LampOpal, LampShade, LampBulb, BookCover, Pane, Canvas,
SconceGlass.
"""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from modelkit import *  # noqa: E402,F403

start()
WOOD, WOOD_NORMAL = wood_images()
UVS = 1 / 12
M = dict(
    table=material('TableWood', '#8a5f3e', roughness=.42, coat=.5, coat_roughness=.3, texture=WOOD, normal=WOOD_NORMAL, normal_strength=.5),
    chair=material('ChairWood', '#4a3020', roughness=.45, coat=.4, coat_roughness=.3, texture=WOOD, normal=WOOD_NORMAL, normal_strength=.5),
    dark=material('DarkWood', '#553623', roughness=.4, coat=.5, coat_roughness=.3, texture=WOOD, normal=WOOD_NORMAL, normal_strength=.5),
    cushion=material('Cushion', '#f2efe8', roughness=.92),
    brass=material('Brass', '#c9a24a', metallic=.9, roughness=.3),
    shade=material('BrassShade', '#c9a24a', metallic=.9, roughness=.3, double_sided=True),
    opal=material('LampOpal', '#fff0d2', roughness=.6, emission='#fff0d2', strength=2.2),
    cloth=material('LampShade', '#f1e3c4', roughness=.9, emission='#ffcf8f', strength=.3, double_sided=True),
    bulb=material('LampBulb', '#ffd9a6', roughness=.6, emission='#ffd9a6', strength=.5),
    cover=material('BookCover', '#ffffff', roughness=.85),
    pages=material('BookPages', '#efe6cf', roughness=.9),
    terracotta=material('Terracotta', '#a8583c', roughness=.85),
    soil=material('Soil', '#3a2a1e', roughness=1),
    leaf=material('Leaf', '#2f5d3a', roughness=.5, coat=.4, coat_roughness=.3, double_sided=True),
    stem=material('Stem', '#49603a', roughness=.7),
    paint=material('Paint', '#f1ece0', roughness=.35, coat=.4, coat_roughness=.3),
    linen=material('Linen', '#ebe2cf', roughness=.95, double_sided=True),
    pane=material('Pane', '#dcebf0', roughness=.04, alpha=.12),
    panel=material('Panel', '#22364a', roughness=.45, coat=.35, coat_roughness=.4),
    gilt=material('Gilt', '#c9a35c', metallic=.85, roughness=.36),
    matboard=material('MatBoard', '#efe7d3', roughness=.95),
    canvas=material('Canvas', '#ffffff', roughness=.6),
    trim=material('TileTrim', '#1d3f93', roughness=.15, coat=.8, coat_roughness=.05),
    copper=material('Copper', '#b8673f', metallic=.95, roughness=.3),
    tin=material('Tin', '#d6d7d8', metallic=.9, roughness=.32),
    ebony=material('Ebony', '#231c18', roughness=.4, coat=.4, coat_roughness=.2),
    sand=material('Sand', '#c4a27a', roughness=1),
    fez=material('Fez', '#9a1a1f', roughness=.95),
    tassel=material('Tassel', '#141212', roughness=.9),
    iron=material('Iron', '#141414', roughness=.5),
    ceiling=material('CeilingPaint', '#f3eee3', roughness=.6),
    sconce=material('SconceGlass', '#f6ead6', roughness=.5, emission='#ffd9a6', strength=.4),
)
wanted = lambda name: not option('--only') or any(part in name for part in option('--only').split(','))
smooth = lambda t: t * t * (3 - 2 * t)


# ---------------------------------------------------------------- local helpers

def wd(part, grain='x'):
    """Box-mapped wood coordinates, grain along the given axis of the part as it is now."""
    part.normal_update()
    return uv_box(part, UVS, grain)


def wl(part):
    return uv_lathe(part, UVS)


def wbox(w, h, d, bev=.08, steps=2, grain=None):
    grain = grain or 'xyz'[max(range(3), key=lambda k: (w, h, d)[k])]
    return wd(box(w, h, d, bev, steps), grain)


def ex_y(outline, y0, y1):
    """An outline of (x, z) points pushed up from y0 to y1."""
    bm = bmesh.new()
    lo = [bm.verts.new((x, y0, z)) for x, z in outline]
    hi = [bm.verts.new((x, y1, z)) for x, z in outline]
    n = len(outline)
    for i in range(n):
        bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    bm.faces.new(lo)
    bm.faces.new(list(reversed(hi)))
    return outward(bm)


def rounded_rect(hx, hz, r, n=4, y=None):
    """Corner-rounded rectangle, as (x, z) points or as (x, y, z) when y is given."""
    pts = []
    for cx, cz, a0 in ((hx - r, hz - r, 0), (-hx + r, hz - r, pi / 2), (-hx + r, -hz + r, pi), (hx - r, -hz + r, 1.5 * pi)):
        for k in range(n + 1):
            a = a0 + pi / 2 * k / n
            pts.append((cx + r * cos(a), cz + r * sin(a)) if y is None else (cx + r * cos(a), y, cz + r * sin(a)))
    return pts


def frustum(w, h, w1, h1, rise):
    """A fielded panel: a w by h rectangle in the xy plane rising to a smaller w1 by h1 flat at z = rise."""
    ring = lambda a, b, z: [(-a / 2, -b / 2, z), (a / 2, -b / 2, z), (a / 2, b / 2, z), (-a / 2, b / 2, z)]
    return loft([ring(w, h, 0), ring(w1, h1, rise)])


def knob(size=1):
    """A turned brass knob pointing +z, its foot at the origin."""
    profile = fillet([(0, 0), (.2, 0), (.2, .08), (.13, .16), (.13, .34), (.3, .5), (.34, .66), (.24, .82), (0, .86)], .04, 1)
    return transform(wl(lathe([(r * size, y * size) for r, y in profile], 14)), rot=(pi / 2, 0, 0))


# ---------------------------------------------------------------- table and chair

def table():
    """A square games table: moulded top, apron with a bead, four turned legs on brass feet."""
    asset = Asset('Table')
    wood, brass = M['table'], M['brass']
    asset.add(wbox(24.8, .7, 24.8, .12, 3), wood, at=(0, -.354, 0))
    asset.add(wbox(24.1, .34, 24.1, .1, 2), wood, at=(0, -.85, 0))
    for side in (-1, 1):
        asset.add(wbox(20.2, 2.3, .7, .06, 1), wood, at=(0, -2.05, side * 10.6))
        asset.add(wbox(19.9, .3, .9, .13, 2), wood, at=(0, -3.08, side * 10.6))
        asset.add(wbox(.7, 2.3, 20.2, .06, 1), wood, at=(side * 10.6, -2.05, 0))
        asset.add(wbox(.9, .3, 19.9, .13, 2), wood, at=(side * 10.6, -3.08, 0))
    leg = fillet([(0, 1.1), (.46, 1.1), (.5, 1.5), (.66, 1.75), (.66, 2.05), (.5, 2.3), (.52, 3.0), (.8, 11.0), (.9, 11.6), (1.0, 12.3), (.98, 12.9),
                  (.74, 13.4), (.6, 13.6), (.6, 13.8), (.86, 13.95), (.86, 14.25), (.7, 14.35), (0, 14.35)], .1, 2)
    foot = fillet([(0, 0), (.5, 0), (.6, .1), (.62, 1.0), (.72, 1.1), (.72, 1.26), (.56, 1.34), (0, 1.34)], .04, 1)
    for x in (-10.7, 10.7):
        for z in (-10.7, 10.7):
            asset.add(wbox(1.75, 2.9, 1.75, .09, 2, 'y'), wood, at=(x, -2.3, z))
            asset.add(wl(lathe(leg, 20)), wood, at=(x, -18, z))
            asset.add(wl(lathe(foot, 20)), brass, at=(x, -18, z))
    return asset.finish(angle=40, weighted=True, uv=True)


def chair():
    """A dining chair: turned front legs, raked back posts, a bowed crest rail over a vase splat, a pillow seat."""
    asset = Asset('Chair')
    wood, cloth = M['chair'], M['cushion']

    def put(part, mat, at=None, rot=None, scale=None, soft=False):
        if at or rot or scale:
            transform(part, at or (0, 0, 0), rot or (0, 0, 0), scale or 1)
        transform(part, at=(0, -18, 0))
        asset.add(part, mat, soft=soft)

    # Seat board, a little wider at the front, and the rails under it.
    outline = [(-3.35, -3.5), (3.35, -3.5)] + [(3.15 + .55 * cos(a), 2.95 + .55 * sin(a)) for a in (0, pi / 8, pi / 4, 3 * pi / 8, pi / 2)] \
        + [(-3.15 + .55 * cos(a), 2.95 + .55 * sin(a)) for a in (pi / 2, 5 * pi / 8, 3 * pi / 4, 7 * pi / 8, pi)]
    put(wd(bevel(prism(outline, .7), .1, 2)), wood, at=(0, 10.95, 0), rot=(pi / 2, 0, 0))
    put(wbox(5.9, 1.3, .7, .07, 1), wood, at=(0, 9.7, 3.05))
    put(wbox(5.9, 1.3, .7, .07, 1), wood, at=(0, 9.7, -3.2))
    for side in (-1, 1):
        put(wbox(.7, 1.3, 5.9, .07, 1), wood, at=(side * 3.2, 9.7, -.07))
    # Front legs, turned below a square block.
    leg = fillet([(0, 0), (.27, 0), (.36, .14), (.36, .5), (.28, .72), (.3, .95), (.44, 1.15), (.44, 1.45), (.34, 1.7), (.5, 6.6), (.5, 6.75), (.62, 6.9),
                  (.62, 7.2), (.44, 7.4), (.5, 7.8), (.6, 8.3), (.5, 8.9), (.46, 9.1), (0, 9.1)], .08, 1)
    stretcher = fillet([(0, -3.3), (.2, -3.3), (.22, -2.6), (.34, -.4), (.34, .4), (.22, 2.6), (.2, 3.3), (0, 3.3)], .15, 2)
    for side in (-1, 1):
        put(wl(lathe(leg, 16)), wood, at=(side * 3.2, 0, 3.05))
        put(wbox(.95, 1.6, .95, .07, 1, 'y'), wood, at=(side * 3.2, 9.7, 3.05))
        put(wl(lathe(stretcher, 10)), wood, at=(side * 3.2, 3.7, -.25), rot=(pi / 2, 0, 0))
    put(wl(lathe(stretcher, 10)), wood, at=(0, 3.7, .2), rot=(0, 0, pi / 2), scale=(1, .97, 1))
    # Back posts: one piece from the floor to the crest, raked back above and below the seat.
    line = spline([(0, -3.95), (5, -3.5), (10.3, -3.2), (12.5, -3.28), (16.5, -3.62), (19.7, -3.95)], 3)
    post_z = lambda y: next((z0 + (z1 - z0) * (y - y0) / (y1 - y0) for (y0, z0), (y1, z1) in zip(line, line[1:]) if y0 <= y <= y1), line[-1][1])
    for side in (-1, 1):
        rings = []
        for y, z in line:
            w = .62 + .2 * min(1, y / 10.3) if y < 10.3 else .82 - .12 * (y - 10.3) / 9.4
            rings.append([(side * 3.2 - w / 2, y, z - w / 2), (side * 3.2 + w / 2, y, z - w / 2), (side * 3.2 + w / 2, y, z + w / 2), (side * 3.2 - w / 2, y, z + w / 2)])
        put(wd(bevel(loft(rings), .08, 1, angle=math.radians(40)), 'y'), wood)
    # Crest rail, bowed back and rising in the middle.
    rings = []
    for i in range(15):
        x = -3.95 + 7.9 * i / 14
        k = 1 - (x / 3.95) ** 2
        yc, hh, zc = 19.45 + .12 * k, .75 + .2 * k, -3.98 - .33 * k
        rings.append([(x, yc - hh, zc - .38), (x, yc - hh, zc + .38), (x, yc + hh, zc + .38), (x, yc + hh, zc - .38)])
    put(wd(bevel(loft(rings), .14, 2, angle=math.radians(40))), wood)
    put(wbox(6.0, .9, .55, .08, 1), wood, at=(0, 12.75, post_z(12.75)))
    # A vase splat between two slats, leaning with the posts.
    half = spline([(.95, 0), (1.2, .9), (1.45, 2.2), (1.05, 3.5), (.7, 4.4), (.95, 5.3), (1.3, 6.0)], 3)
    splat = prism([(x, y) for x, y in half] + [(-x, y) for x, y in reversed(half)], .34)
    transform(splat, at=(0, 0, -.17))
    put(wd(bevel(splat, .06, 1, angle=math.radians(50)), 'y'), wood, at=(0, 13.0, -3.3), rot=(-.17, 0, 0))
    for side in (-1, 1):
        slat = transform(wbox(.55, 6.1, .3, .06, 1, 'y'), at=(0, 3.05, 0))
        put(slat, wood, at=(side * 2.05, 12.95, -3.3), rot=(-.155, 0, 0))
    # The cushion: a soft pillow with a piped seam.
    pillow = box(6.5, .9, 6.0, .36, 4)
    for vert in pillow.verts:
        if vert.co.y > 0:
            vert.co.y += .3 * max(0, 1 - (vert.co.x / 3.25) ** 2) * max(0, 1 - (vert.co.z / 3.0) ** 2)
    put(wd(pillow), cloth, at=(0, 11.3, .15), soft=True)
    put(wd(tube(rounded_rect(3.25, 3.0, .36, 4, y=11.3), .09, 6, closed=True)), cloth, at=(0, 0, .15), soft=True)
    return asset.finish(angle=40, weighted=True, uv=True)


# ---------------------------------------------------------------- lamps

def pendant():
    """The lamp over the table: a ceiling rose, a rod with two knuckles, a spun brass shade and its opal glass."""
    asset = Asset('PendantLamp')
    brass = M['brass']
    asset.add(lathe(fillet([(0, 45.25), (.45, 45.25), (.6, 45.4), (1.5, 45.55), (2.0, 45.8), (2.0, 46), (0, 46)], .06, 2), 32), brass)
    asset.add(lathe([(0, 27.5), (.14, 27.5), (.14, 45.4), (0, 45.4)], 12), brass)
    for y in (29.2, 44.3):
        asset.add(lathe(fillet([(0, y - .45), (.16, y - .45), (.3, y - .2), (.34, y), (.3, y + .2), (.16, y + .45), (0, y + .45)], .08, 2), 16), brass)
    asset.add(lathe(fillet([(0, 27.45), (.75, 27.45), (.9, 27.6), (.7, 27.85), (.34, 28.0), (.3, 28.5), (0, 28.5)], .06, 2), 24), brass)
    # The shade is a thin shell: the inside first (from the crown down to the rim), then up the outside.
    outside = spline([(5.0, 24.2), (4.86, 24.62), (4.3, 25.5), (3.25, 26.5), (1.95, 27.2), (.9, 27.52), (.3, 27.62)], 4)
    inside = [(max(0, r - .07), y - .05) for r, y in reversed(outside)]
    asset.add(lathe([(0, 27.56)] + inside + [(5.0, 24.14)] + outside + [(0, 27.63)], 48), M['shade'])
    asset.add(transform(torus(5.0, .1, 48, 8), at=(0, 24.2, 0), rot=(pi / 2, 0, 0)), brass)
    # A brass gallery ring holds the opal glass under the lamp.
    asset.add(lathe([(4.1, 24.62), (4.84, 24.62), (4.84, 24.74), (4.1, 24.74), (4.1, 24.62)], 48), brass)
    asset.add(lathe(fillet([(0, 24.3), (2.4, 24.34), (3.9, 24.5), (4.24, 24.66), (4.24, 24.72), (0, 24.72)], .05, 2), 48), M['opal'])
    return asset.finish(angle=40)


def standing():
    """The standing lamp: a weighted foot, a turned stem, a bulb in a harp and a cloth shade."""
    asset = Asset('StandingLamp')
    brass = M['brass']
    asset.add(lathe(fillet([(0, 0), (3.5, 0), (3.7, .15), (3.7, .5), (3.3, .8), (2.2, 1.0), (1.2, 1.5), (.6, 2.3), (.4, 2.7), (0, 2.7)], .1, 2), 36), brass)
    asset.add(lathe([(0, 2.5), (.22, 2.5), (.22, 36), (0, 36)], 12), brass)
    for y, s in ((8.5, 1), (21, 1.25), (33.5, 1)):
        asset.add(lathe(fillet([(0, y - .9 * s), (.24, y - .9 * s), (.42 * s, y - .5 * s), (.55 * s, y), (.42 * s, y + .5 * s), (.24, y + .9 * s), (0, y + .9 * s)], .1, 2), 16), brass)
    asset.add(lathe(fillet([(0, 35.6), (.5, 35.6), (.62, 35.8), (.62, 36.9), (.5, 37.0), (0, 37.0)], .05, 1), 16), brass)
    asset.add(transform(sphere(1.1, 20, 12, scale=(1, 1.15, 1)), at=(0, 38.1, 0)), M['bulb'], soft=True)
    for side in (-1, 1):
        asset.add(tube(spline([(side * .55, 36.4, 0), (side * 1.55, 37.4, 0), (side * 1.6, 39.4, 0), (side * .8, 41.5, 0), (0, 42.05, 0)], 4), .07, 6), brass, soft=True)
    asset.add(radial(lambda i, a: tube([(0, 42.05, 0), (0, 42.0, 2.5)], .06, 5), 3), brass)
    asset.add(lathe(fillet([(0, 41.9), (.26, 41.9), (.3, 42.2), (.16, 42.4), (.3, 42.7), (.16, 43.0), (0, 43.1)], .04, 1), 12), brass)
    wall = spline([(4.72, 35.0), (4.2, 36.9), (3.55, 38.9), (2.95, 40.6), (2.5, 42.0)], 3)
    asset.add(lathe(wall, 48), M['cloth'], soft=True)
    asset.add(transform(torus(4.72, .09, 48, 6), at=(0, 35.0, 0), rot=(pi / 2, 0, 0)), M['cloth'], soft=True)
    asset.add(transform(torus(2.5, .08, 36, 6), at=(0, 42.0, 0), rot=(pi / 2, 0, 0)), M['cloth'], soft=True)
    return asset.finish(angle=40)


# ---------------------------------------------------------------- case furniture

def sideboard():
    """A long sideboard: a moulded top, four drawers over four panelled doors, turned feet."""
    asset = Asset('Sideboard')
    wood, brass = M['dark'], M['brass']
    asset.add(wbox(37, 16.5, 9.4, .1, 2), wood, at=(0, 11.65, 0))
    asset.add(wbox(38.4, .9, 10.6, .16, 3), wood, at=(0, 20.15, 0))
    asset.add(wbox(37.7, .42, 10.0, .14, 2), wood, at=(0, 19.6, 0))
    asset.add(wbox(37.7, .9, 10.0, .16, 2), wood, at=(0, 3.45, 0))
    foot = fillet([(0, 0), (.48, 0), (.62, .3), (.72, 1.2), (.5, 1.9), (.6, 2.3), (.78, 2.5), (.78, 3.05), (0, 3.05)], .1, 2)
    for x in (-17.3, -5.8, 5.8, 17.3):
        for z in (-3.8, 3.8):
            asset.add(wl(lathe(foot, 16)), wood, at=(x, 0, z))
    for i, x in enumerate((-13.65, -4.55, 4.55, 13.65)):
        # A framed door: a pocket cut into the slab, a fielded panel standing in it.
        slab = cut(box(8.4, 11.2, .3, .07, 1), transform(box(6.2, 9.0, .4), at=(0, 0, .25)))
        asset.add(wd(slab, 'y'), wood, at=(x, 9.95, 4.82))
        asset.add(wd(frustum(5.9, 8.7, 4.5, 7.3, .14), 'y'), wood, at=(x, 9.95, 4.84))
        asset.add(knob(), brass, at=(x + (3.55 if i % 2 == 0 else -3.55), 10.6, 4.95))
        # A drawer with a drop handle between two rosettes.
        asset.add(wbox(8.4, 2.9, .3, .07, 1), wood, at=(x, 17.5, 4.82))
        asset.add(wd(frustum(7.3, 1.9, 6.7, 1.3, .08)), wood, at=(x, 17.5, 4.95))
        for dx in (-1.1, 1.1):
            asset.add(knob(.62), brass, at=(x + dx, 17.75, 4.99))
        bail = spline([(-1.1, 17.72, 5.38), (-1.0, 17.2, 5.42), (0, 16.95, 5.42), (1.0, 17.2, 5.42), (1.1, 17.72, 5.38)], 3)
        asset.add(wd(tube([(px + x, py, pz) for px, py, pz in bail], .075, 6)), brass, soft=True)
    for side in (-1, 1):
        asset.add(wd(frustum(6.9, 12.6, 5.5, 11.2, .16), 'y'), wood, at=(side * 18.48, 11.3, 0), rot=(0, side * pi / 2, 0))
    return asset.finish(angle=40, weighted=True, uv=True)


def picture_frame():
    """A moulded frame, mitred at the corners, for the map over the sideboard."""
    asset = Asset('PictureFrame')
    profile = [(0, 0), (0, .6), (.18, .82), (.5, .9), (.8, .9), (.95, .72), (1.25, .58), (1.5, .62), (1.62, .5), (1.75, .3), (1.75, 0)]
    bm = bmesh.new()
    rings = [[bm.verts.new((sx * (12.5 - d), sy * (12.5 - d), z)) for d, z in profile] for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    n = len(profile)
    for i in range(4):
        a, b = rings[i], rings[(i + 1) % 4]
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    outward(bm)
    bm.normal_update()
    layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        centre = face.calc_center_median()
        u, v = (0, 1) if abs(centre.y) > abs(centre.x) else (1, 0)
        w = 2 if abs(face.normal.z) < .7 else v
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = (co[u] * UVS, co[w] * UVS)
    asset.add(bm, M['dark'])
    return asset.finish(angle=30, uv=True)


def bookcase():
    """An open bookcase: plinth, five bays of shelves on a planked back, a stepped cornice."""
    asset = Asset('Bookcase')
    wood = M['dark']
    asset.add(wbox(36.9, 1.0, 8.85, .12, 2), wood, at=(0, .5, .24))
    for side in (-1, 1):
        asset.add(wbox(.9, 43.4, 8.4, .06, 1), wood, at=(side * 17.55, 22.5, 0))
        asset.add(wbox(1.4, 42.9, .4, .1, 2), wood, at=(side * 17.35, 22.3, 4.3))
        for y in (2.0, 42.6):
            asset.add(wbox(1.6, 1.3, .5, .1, 1), wood, at=(side * 17.35, y, 4.36))
    for i in range(1, 5):
        asset.add(wbox(34.4, .6, 7.7, .05, 1), wood, at=(0, 1.0 + i * 8.6, -.1))
        asset.add(wbox(34.4, .34, .3, .1, 2), wood, at=(0, 1.0 + i * 8.6, 3.78))
    asset.add(wbox(34.8, 42.9, .12, 0, 1, 'y'), wood, at=(0, 22.5, -4.1))
    for k in range(8):
        asset.add(wbox(4.3, 43.2, .3, .05, 1), wood, at=(-15.19 + k * 4.34, 22.5, -4.02))
    asset.add(wbox(35.9, 1.0, 8.28, .06, 1), wood, at=(0, 44.2, 0))
    for w, h, d, y, r, back in ((36.5, .5, 8.65, 43.75, .1, -4.19), (37.2, .56, 9.0, 44.25, .2, -4.17), (37.9, .45, 9.35, 44.775, .1, -4.15)):
        asset.add(wbox(w, h, d, r, 2), wood, at=(0, y, d / 2 + back))
    return asset.finish(angle=40, weighted=True, uv=True)


def book(name, spine, bands, label=False):
    """A unit hardback for instancing: cover boards and spine in one piece round a paper block."""
    asset = Asset(name)
    zb = .488 - spine
    arc = [(-.5, zb), (-.3, zb + spine * .75), (0, zb + spine), (.3, zb + spine * .75), (.5, zb)]
    cover = [(-.5, -.5)] + arc + [(.5, -.5), (.42, -.5), (.42, .39), (-.42, .39), (-.42, -.5)]
    asset.add(ex_y(cover, -.5, .5), M['cover'])
    asset.add(transform(box(.88, .94, .9), at=(0, 0, -.03)), M['pages'])
    raised = [(x * 1.03, z + .012) for x, z in arc]
    for y, h in bands:
        asset.add(ex_y([(-.515, .36)] + raised + [(.515, .36)], y - h / 2, y + h / 2), M['cover'])
    if label:
        asset.add(transform(box(.64, .2, .05), at=(0, .2, zb + spine * .7)), M['cover'])
    return asset.finish(angle=35, weld=1e-6)


# ---------------------------------------------------------------- the plant

def plant():
    """A big-leaved house plant in a terracotta pot on its saucer."""
    asset = Asset('Plant')
    clay = M['terracotta']
    asset.add(lathe(fillet([(0, 0), (3.9, 0), (4.3, .25), (4.45, .72), (4.25, .72), (3.95, .42), (0, .42)], .06, 1), 36), clay)
    pot = fillet([(0, .3), (3.4, .3), (3.5, .55), (4.52, 6.95), (4.86, 7.0), (4.95, 7.2), (4.95, 7.85), (4.85, 8.0), (4.5, 8.0), (4.38, 7.85), (4.3, 6.6), (0, 6.6)], .08, 2, keep=(10,))
    asset.add(lathe(pot, 40), clay)
    asset.add(lathe([(0, 6.5), (4.33, 6.5), (4.35, 7.05), (3.0, 7.3), (1.2, 7.45), (0, 7.5)], 32), M['soil'])
    rng = random.Random(11)
    up = Vector((0, 1, 0))

    def leaf(base, direction, length, width, fold=.2, droop=.16):
        d = direction.normalized()
        s = d.cross(up).normalized()
        n = s.cross(d).normalized()
        rows = []
        for i in range(10):
            u = i / 9
            half = width / 2 * max(.06, sin(pi * min(1, u * 1.04) ** .8) ** .8)
            row = []
            for v in (-1, -.55, 0, .55, 1):
                row.append(base + d * (length * u) + s * (v * half) + n * (fold * abs(v) * half - droop * length * u * u))
            rows.append(row)
        return grid(rows)

    plan = [(0.3, 27, 2.2), (1.6, 22, 5.5), (2.85, 17, 7.5), (4.1, 24, 4.2), (5.3, 12.5, 8.5)]
    for turn, height, reach in plan:
        c, sn = cos(turn), sin(turn)
        path = spline([(c * .6, 6.9, sn * .6), (c * (.6 + reach * .22), 7 + height * .42, sn * (.6 + reach * .22)),
                       (c * (.6 + reach * .62), 7 + height * .8, sn * (.6 + reach * .62)), (c * (.6 + reach), 7 + height, sn * (.6 + reach))], 6)
        asset.add(tube(path, lambda t: .3 - .17 * t, 6), M['stem'], soft=True)
        for k, t in enumerate((.48, .74, 1)):
            index = min(len(path) - 1, round(t * (len(path) - 1)))
            point = Vector(path[index])
            tangent = (Vector(path[index]) - Vector(path[index - 1])).normalized()
            if t == 1:
                direction = (tangent + Vector((c, .25, sn)) * .6).normalized()
            else:
                swing = turn + (1.25 if k % 2 == 0 else -1.25) + rng.uniform(-.25, .25)
                direction = Vector((cos(swing), .32 + rng.uniform(-.1, .2), sin(swing))).normalized()
            base = point + direction * 1.5
            asset.add(tube([point - direction * .1, point + direction * .8, base + direction * .15], [.13, .1, .08], 5), M['stem'], soft=True)
            asset.add(leaf(base, direction, 6.4 + rng.uniform(0, 2.2), 3.3 + rng.uniform(0, 1.0)), M['leaf'], soft=True)
    return asset.finish(angle=40)


# ---------------------------------------------------------------- window and wall

def window_unit():
    """A tall six-pane window in a painted casing, with linen curtains tied back on a brass rod."""
    asset = Asset('WindowUnit')
    paint, linen, brass = M['paint'], M['linen'], M['brass']
    # The casing: reveal, flat architrave and a back band, mitred round the head.
    profile = [(0, -1.3), (0, .22), (.12, .36), (.3, .36), (.42, .28), (1.15, .28), (1.3, .5), (1.62, .56), (1.78, .44), (1.78, -.1), (.45, -.1), (.45, -1.3)]
    stations = [lambda d: (-10.6 - d, -.2), lambda d: (-10.6 - d, 31.6 + d), lambda d: (10.6 + d, 31.6 + d), lambda d: (10.6 + d, -.2)]
    asset.add(loft([[(*place(d), z) for d, z in profile] for place in stations]), paint)
    asset.add(transform(box(25.7, .3, .8, .06, 1), at=(0, 33.5, .28)), paint)
    asset.add(transform(box(26.5, .42, 1.25, .13, 2), at=(0, 33.82, .5)), paint)
    # The stool (inner sill) with its horns, and the apron under it.
    asset.add(transform(box(25.0, .7, 5.2, .22, 3), at=(0, .05, 1.1)), paint)
    asset.add(transform(box(24.2, 1.5, .42, .1, 2), at=(0, -1.0, .2)), paint)
    asset.add(transform(box(24.2, .3, .56, .12, 2), at=(0, -1.7, .26)), paint)
    # The sash: stiles and rails, a mullion and two transoms.
    for part, at in ((box(21.3, 1.6, .8, .1, 1), (0, 1.1, -.45)), (box(21.3, 1.1, .8, .1, 1), (0, 31.15, -.45)), (box(.9, 29.0, .9, .1, 1), (0, 16.2, -.45))):
        asset.add(transform(part, at=at), paint)
    for side in (-1, 1):
        asset.add(transform(box(1.0, 31.3, .84, .1, 1), at=(side * 10.25, 16, -.45)), paint)
    for y in (11.47, 21.03):
        asset.add(transform(box(19.8, .8, .86, .1, 1), at=(0, y, -.45)), paint)
    glass = bmesh.new()
    glass.faces.new([glass.verts.new(p) for p in ((-10.6, .3, -.7), (10.6, .3, -.7), (10.6, 31.7, -.7), (-10.6, 31.7, -.7))])
    asset.add(glass, M['pane'])
    # The rod, its finials and brackets.
    asset.add(transform(cylinder(.22, .22, 36, 12), at=(0, 35.4, 2.4), rot=(0, 0, pi / 2)), brass)
    finial = fillet([(0, 0), (.3, 0), (.34, .2), (.24, .4), (.55, .9), (.6, 1.3), (.4, 1.75), (.14, 2.0), (.1, 2.4), (0, 2.5)], .08, 2)
    for side in (-1, 1):
        asset.add(transform(lathe(finial, 16), at=(side * 17.9, 35.4, 2.4), rot=(0, 0, -side * pi / 2)), brass)
    for x in (-17.45, 0, 17.45):
        asset.add(transform(cylinder(.15, .15, 2.5, 10), at=(x, 35.4, 1.2), rot=(pi / 2, 0, 0)), brass)
        asset.add(transform(cylinder(.62, .62, .14, 16, .04, 1), at=(x, 35.4, .07), rot=(pi / 2, 0, 0)), brass)
        asset.add(transform(torus(.3, .09, 12, 6), at=(x, 35.4, 2.4), rot=(0, pi / 2, 0)), brass)
    # The curtains: pleated cloth gathered by a tie-back about a third of the way up.
    top, bottom, tie = 34.95, -2.0, 11.5
    for side in (-1, 1):
        rows = []
        for j in range(19):
            y = top + (bottom - top) * j / 18
            if y >= tie:
                width = 2.3 + 4.1 * smooth((y - tie) / (top - tie)) ** 1.25
            else:
                width = 2.3 + 1.7 * smooth((tie - y) / (tie - bottom))
            outer = 16.8 - .3 * max(0, 1 - abs(y - tie) / 9)
            amp = min(.95, .4 * (6.4 / width) ** .62)
            rows.append([(side * (outer - width * i / 28), y, 2.4 + amp * sin(pi / 2 * i)) for i in range(29)])
        asset.add(grid(rows), linen, soft=True)
        band = [(side * 15.35 + 1.2 * cos(TAU * k / 20), tie + .25 * cos(TAU * k / 20) * side, 2.4 + 1.12 * sin(TAU * k / 20)) for k in range(20)]
        asset.add(tube(band, .17, 6, closed=True), linen, soft=True)
        asset.add(transform(cylinder(.13, .13, 2.5, 8), at=(side * 16.7, tie + .2, 1.25), rot=(pi / 2, 0, 0)), brass)
        asset.add(transform(sphere(.34, 12, 8), at=(side * 16.7, tie + .2, 2.55)), brass)
        asset.add(transform(cylinder(.5, .5, .12, 14, .03, 1), at=(side * 16.7, tie + .2, .06), rot=(pi / 2, 0, 0)), brass)
        for i in range(2, 28, 4):
            asset.add(transform(torus(.36, .05, 10, 5), at=(side * (16.8 - 6.4 * i / 28), 35.3, 2.4), rot=(0, pi / 2, 0)), brass)
    return asset.finish(angle=40, weighted=True)


def wall_panel():
    """One bay of painted wainscot: skirting, a raised and fielded panel between stiles and rails, a dado rail.
    Relief only (no back, no ends), so bays tile along a wall and the wall can be seen through from behind."""
    asset = Asset('WallPanel')
    bm = bmesh.new()
    cache = {}

    def vert(x, y, z):
        key = (round(x, 5), round(y, 5), round(z, 5))
        if key not in cache:
            cache[key] = bm.verts.new((x, y, z))
        return cache[key]

    def quad(a, b, c, d):
        face = bm.faces.new((vert(*a), vert(*b), vert(*c), vert(*d)))
        face.normal_update()
        if face.normal.z < -1e-6 or (abs(face.normal.z) <= 1e-6 and face.normal.y < 0):
            face.normal_flip()

    xs = (-6.2, -4.9, 4.9, 6.2)
    skirting = [(0, .46), (1.45, .46), (1.62, .42), (1.78, .32), (1.9, .2), (3.4, .2)]
    dado = [(17.0, .2), (18.6, .2), (18.7, .3), (18.85, .44), (19.05, .56), (19.3, .62), (19.6, .62), (19.78, .54), (19.9, .42), (20, .3), (20, 0)]
    for profile in (skirting, dado):
        for (y0, z0), (y1, z1) in zip(profile, profile[1:]):
            for x0, x1 in zip(xs, xs[1:]):
                quad((x0, y0, z0), (x1, y0, z0), (x1, y1, z1), (x0, y1, z1))
    for x0, x1 in ((xs[0], xs[1]), (xs[2], xs[3])):
        quad((x0, 3.4, .2), (x1, 3.4, .2), (x1, 17.0, .2), (x0, 17.0, .2))
    # The panel: a moulded step down from the frame, a flat margin, a slope up to the raised field.
    steps = [(0, .2), (.12, .12), (.3, .05), (.95, .05), (1.75, .23)]
    ring = lambda inset, z: [(-4.9 + inset, 3.4 + inset, z), (4.9 - inset, 3.4 + inset, z), (4.9 - inset, 17.0 - inset, z), (-4.9 + inset, 17.0 - inset, z)]
    for (i0, z0), (i1, z1) in zip(steps, steps[1:]):
        a, b = ring(i0, z0), ring(i1, z1)
        for k in range(4):
            quad(a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k])
    quad(*ring(*steps[-1]))
    asset.add(bm, M['panel'])
    return asset.finish(angle=24)


# ---------------------------------------------------------------- textures painted here (numpy)

def _rgb(color):
    value = int(color.lstrip('#'), 16)
    return ((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255


def _lay(canvas, cover, color):
    import numpy as np
    cover = np.clip(cover, 0, 1)[..., None]
    canvas[:] = canvas * (1 - cover) + np.array(_rgb(color)) * cover


def _cover(distance, pixel):
    import numpy as np
    return np.clip(.5 - distance / pixel, 0, 1)


def _oval(x, y, cx, cy, rx, ry, turn=0):
    import numpy as np
    c, s = cos(turn), sin(turn)
    dx, dy = x - cx, y - cy
    u, v = dx * c + dy * s, -dx * s + dy * c
    return (np.sqrt((u / rx) ** 2 + (v / ry) ** 2) - 1) * min(rx, ry)


def value_noise(size, cells, seed, octaves=4):
    """Smooth value noise that tiles, 0..1."""
    import numpy as np
    rng = np.random.default_rng(seed)
    out, amp, total = np.zeros((size, size)), 1.0, 0.0
    for octave in range(octaves):
        n = cells * 2 ** octave
        grid = rng.random((n, n))
        t = np.arange(size) * n / size
        i0 = np.floor(t).astype(int) % n
        i1 = (i0 + 1) % n
        f = t - np.floor(t)
        f = f * f * (3 - 2 * f)
        fx, fy = f[None, :], f[:, None]
        layer = (grid[i0][:, i0] * (1 - fx) + grid[i0][:, i1] * fx) * (1 - fy) + (grid[i1][:, i0] * (1 - fx) + grid[i1][:, i1] * fx) * fy
        out += layer * amp
        total += amp
        amp *= .5
    return out / total


def marble_image(size=1024, seed=5):
    """White Marmara marble: a cloudy ground with grey veins wandering across it."""
    import numpy as np
    n1, n2 = value_noise(size, 3, seed, 5), value_noise(size, 6, seed + 1, 4)
    y, x = (np.mgrid[0:size, 0:size] + .5) / size
    veins = np.exp(-np.abs(np.sin((x * 2.2 + y * .9 + n1 * 3.8) * pi)) * 16) * .9
    veins += np.exp(-np.abs(np.sin((x * .8 - y * 1.9 + n2 * 2.6) * pi)) * 34) * .45
    tone = np.clip(.94 + (n2 - .5) * .1 - veins * .3, 0, 1)
    rgba = np.stack([tone, tone * .985, tone * .955, np.ones_like(tone)], axis=-1)
    return image_from_pixels('T_Marble', size, size, rgba.astype(np.float32).ravel())


def iznik_tile(size=512):
    """One Iznik tile (it repeats): an eight-petalled rosette, red tulips toward the edges, saz leaves on the
    diagonals, and quarter medallions in the corners that join into whole ones across four tiles."""
    import numpy as np
    canvas = np.ones((size, size, 3)) * np.array(_rgb('#f4f0e5'))
    y, x = (np.mgrid[0:size, 0:size] + .5) / size
    px = 1 / size
    cobalt, turquoise, red, green, cream = '#1d3f93', '#2c9a96', '#b3322a', '#3d8653', '#f4f0e5'
    cx, cy = x - .5, y - .5
    r, a = np.hypot(cx, cy), np.arctan2(cy, cx)
    # The rosette.
    _lay(canvas, _cover(r - .23 * (.55 + .45 * np.abs(np.cos(4 * a))), px), cobalt)
    _lay(canvas, _cover(np.abs(r - .1) - .009, px), cream)
    _lay(canvas, _cover(r - .085, px), turquoise)
    _lay(canvas, _cover(r - .036, px), red)
    # Tulips toward the middle of each edge.
    for turn in (0, pi / 2, pi, 1.5 * pi):
        c, s = cos(turn), sin(turn)
        along, side = cx * c + cy * s, -cx * s + cy * c
        t, k = along - .345, .09
        cup = np.minimum.reduce([_oval(side, t, 0, 0, .5 * k, .62 * k), _oval(side, t, -.3 * k, .38 * k, .2 * k, .55 * k, .42),
                                 _oval(side, t, .3 * k, .38 * k, .2 * k, .55 * k, -.42), _oval(side, t, 0, .4 * k, .2 * k, .6 * k)])
        stem = np.maximum(np.abs(side) - .007, np.abs(along - .25) - .05)
        _lay(canvas, _cover(stem, px), green)
        _lay(canvas, _cover(cup - .006, px), cobalt)
        _lay(canvas, _cover(cup + .002, px), red)
    # Saz leaves on the diagonals, curling.
    for turn in (pi / 4, 3 * pi / 4, 5 * pi / 4, 7 * pi / 4):
        c, s = cos(turn), sin(turn)
        along, side = cx * c + cy * s, -cx * s + cy * c
        bend = side + 2.2 * (along - .3) ** 2
        leaf = _oval(bend, along, 0, .31, .042, .13)
        _lay(canvas, _cover(leaf - .005, px), cobalt)
        _lay(canvas, _cover(leaf + .002, px), green)
        _lay(canvas, _cover(np.maximum(np.abs(bend) - .004, np.abs(along - .31) - .1), px), cream)
    # Quarter medallions in the corners.
    kx, ky = x - np.round(x), y - np.round(y)
    rk, ak = np.hypot(kx, ky), np.arctan2(ky, kx)
    _lay(canvas, _cover(rk - .19, px), cobalt)
    _lay(canvas, _cover(rk - .155, px), cream)
    _lay(canvas, _cover(rk - .13 * (.45 + .55 * np.abs(np.cos(2 * ak))), px), turquoise)
    _lay(canvas, _cover(rk - .032, px), red)
    # Half rosettes at the middles of the edges.
    mx = np.where(np.abs(cx) > np.abs(cy), x - np.round(x), cx)
    my = np.where(np.abs(cx) > np.abs(cy), cy, y - np.round(y))
    rm = np.hypot(mx, my)
    _lay(canvas, _cover(np.abs(rm - .06) - .01, px), cobalt)
    # Grout at the edges.
    edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
    _lay(canvas, _cover(edge - .006, px) * .85, '#d6d0c2')
    rgba = np.concatenate([canvas, np.ones((size, size, 1))], axis=-1)
    return image_from_pixels('T_IznikTile', size, size, rgba.astype(np.float32).ravel())


def rect_sweep(hw, hh, profile):
    """Sweep a moulding profile [(inward, height)] round a rectangle of half sizes hw, hh, mitred at the
    corners, in the xy plane with the height along +z. Open: the moulding's back lies on z = 0."""
    bm = bmesh.new()
    rings = [[bm.verts.new((sx * (hw - d), sy * (hh - d), z)) for d, z in profile] for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    n = len(profile)
    for i in range(4):
        a, b = rings[i], rings[(i + 1) % 4]
        for k in range(n - 1):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if sum(face.normal.z * face.calc_area() for face in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def uv_wall(bm, size, x0=0, y0=0):
    """Texture coordinates for a face in the xy plane: one texture repeat per size units."""
    layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = ((co.x - x0) / size, (co.y - y0) / size)
    return bm


def quad_uv(corners, uvs):
    """One textured quad from four corners (counter-clockwise seen from its front) and their coordinates."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new(c) for c in corners])
    layer = bm.loops.layers.uv.verify()
    for loop, uv in zip(face.loops, uvs):
        loop[layer].uv = uv
    return bm


# ---------------------------------------------------------------- the door

DOOR_W, DOOR_H = 22.6, 52.0


def door():
    """A tall panelled walnut door in a painted casing with plinth blocks and a corniced head: four fielded
    panels, a brass lever on a long backplate, three ball-tipped hinges, a marble threshold."""
    asset = Asset('Door')
    paint, wood, brass = M['paint'], M['dark'], M['brass']
    w, h = DOOR_W, DOOR_H
    # The casing: the reveal back into the wall, a flat architrave with a bead, mitred round the head.
    # Its outer edge is a back band, thicker than the wainscot's dado rail, so the panelling stops against it.
    profile = [(0, -1.5), (0, .22), (.12, .36), (.3, .36), (.42, .28), (1.3, .28), (1.45, .5), (1.75, .58), (1.86, .5), (1.92, .5),
               (1.97, .66), (2.04, .78), (2.36, .78), (2.44, .7), (2.44, -.05), (.5, -.05), (.5, -1.5)]
    stations = [lambda d: (-w / 2 - d, 5.0), lambda d: (-w / 2 - d, h + d), lambda d: (w / 2 + d, h + d), lambda d: (w / 2 + d, 5.0)]
    asset.add(loft([[(*place(d), z) for d, z in profile] for place in stations]), paint)
    for side in (-1, 1):
        # Plinth blocks: the casing stands on them and the skirting runs into them (they stand prouder than it).
        asset.add(transform(box(2.8, 5.0, 1.0, .08, 1), at=(side * (w / 2 + 1.35), 2.5, .45)), paint)
        asset.add(transform(box(2.6, 1.6, 1.05, .3, 2), at=(side * (w / 2 + 1.35), 4.4, .47)), paint)
        asset.add(transform(box(.5, 5.2, 1.4), at=(side * (w / 2 + .25), 2.6, -.78)), paint)
    # The head: a frieze over the casing and a stepped cornice.
    top = h + 2.44
    asset.add(transform(box(w + 5.2, 2.2, .82, .06, 1), at=(0, top + 1.1, .41)), paint)
    for width, height, depth, y in ((w + 5.7, .32, 1.05, top + 2.36), (w + 6.2, .5, 1.35, top + 2.75), (w + 6.7, .3, 1.55, top + 3.15)):
        asset.add(transform(box(width, height, depth, .1, 2), at=(0, y, depth / 2)), paint)
    # The leaf: a slab with four pockets, and a fielded panel standing in each pocket.
    lw, lh, thick, front = w - .14, h - .1, 1.0, -.1
    stile, rail_top, rail_lock, rail_low = 2.7, 2.7, 3.8, 5.2
    lock_y = 22.0
    columns = [(-lw / 2 + stile, -1.1), (1.1, lw / 2 - stile)]
    rows = [(.06 + rail_low, lock_y - rail_lock / 2), (lock_y + rail_lock / 2, .06 + lh - rail_top)]
    pockets = [(x0, x1, y0, y1) for x0, x1 in columns for y0, y1 in rows]
    cutters = join(*[transform(box(x1 - x0, y1 - y0, .6), at=((x0 + x1) / 2, (y0 + y1) / 2, front + .02)) for x0, x1, y0, y1 in pockets])
    slab = cut(transform(box(lw, lh, thick, .08, 1), at=(0, .06 + lh / 2, front - thick / 2)), cutters)
    asset.add(wd(slab, 'y'), wood)
    for x0, x1, y0, y1 in pockets:
        pw, ph = x1 - x0, y1 - y0
        asset.add(wd(frustum(pw - .5, ph - .5, pw - 2.2, ph - 2.2, .22), 'y'), wood, at=((x0 + x1) / 2, (y0 + y1) / 2, front - .28))
        bead = rect_sweep(pw / 2, ph / 2, [(0, 0), (0, .12), (.07, .22), (.18, .25), (.27, .16), (.3, 0)])
        asset.add(wd(bead, 'y'), wood, at=((x0 + x1) / 2, (y0 + y1) / 2, front - .28))
    # The lever, on the side away from the hinges, on a long backplate with a keyhole below it.
    hx = lw / 2 - 1.55
    plate = box(1.15, 7.2, .14, .06, 2)
    asset.add(plate, brass, at=(hx, lock_y, front + .07))
    asset.add(transform(cylinder(.1, .1, .03, 12), at=(hx, lock_y - 2.2, front + .145), rot=(pi / 2, 0, 0)), M['iron'])
    asset.add(transform(box(.09, .32, .022), at=(hx, lock_y - 2.42, front + .148)), M['iron'])
    rose = fillet([(0, 0), (.42, 0), (.42, .1), (.3, .2), (.2, .3), (.17, .5), (0, .5)], .04, 2)
    asset.add(transform(lathe(rose, 20), rot=(pi / 2, 0, 0)), brass, at=(hx, lock_y + .9, front + .13))
    lever = spline([(hx, lock_y + .9, front + .55), (hx, lock_y + .9, front + 1.15), (hx - .6, lock_y + .86, front + 1.32), (hx - 2.0, lock_y + .7, front + 1.3), (hx - 3.2, lock_y + .52, front + 1.22)], 5)
    asset.add(tube(lever, lambda t: .16 + .05 * t * t, 12), brass, soft=True)
    asset.add(transform(sphere(.24, 16, 10, scale=(1.4, .9, .9)), at=(hx - 3.25, lock_y + .5, front + 1.22)), brass, soft=True)
    # Hinges on the room side of the hinge edge.
    for y in (6.0, 26.0, 46.5):
        knuckle = fillet([(0, -1.75), (.12, -1.75), (.15, -1.65), (.26, -1.55), (.26, 1.55), (.15, 1.65), (.12, 1.75), (0, 1.75)], .03, 1)
        asset.add(transform(lathe(knuckle, 16), at=(-lw / 2 + .02, y, front + .18)), brass)
        asset.add(transform(box(.9, 3.0, .06), at=(-lw / 2 + .5, y, front + .03)), brass)
    asset.add(transform(box(w - .1, .3, 2.6, .08, 1), at=(0, .15, -.9)), M['marble'])
    # The parts are separate solids that touch: keep them apart rather than welding where they meet.
    return asset.finish(angle=40, weighted=True, uv=True, weld=0)


# ---------------------------------------------------------------- paintings

# Frames for the pictures in assets/art: name, picture width and height (room units), mat, moulding, style.
PAINTINGS = [('Painting_Large', 30.0, 16.875, 2.0, 2.7, 'gilt'), ('Painting_Medium', 18.0, 12.0, 1.9, 1.9, 'walnut'),
             ('Painting_Portrait', 10.5, 14.0, 1.7, 1.8, 'walnut'), ('Painting_Small', 13.5, 9.0, 1.4, 1.5, 'walnut')]


def painting(name, pw, ph, mat, moulding, style):
    """A framed picture: the moulding, a cream mat with a bevelled window and the picture face (material Canvas,
    texture coordinates 0..1 across it, the game gives it the picture). Origin at the picture's centre, the
    back of the frame on z = 0, facing +z."""
    asset = Asset(name)
    hw, hh = pw / 2 + mat, ph / 2 + mat
    pz, mz = .32, .44
    asset.add(quad_uv([(-pw / 2 - .1, -ph / 2 - .1, pz), (pw / 2 + .1, -ph / 2 - .1, pz), (pw / 2 + .1, ph / 2 + .1, pz), (-pw / 2 - .1, ph / 2 + .1, pz)],
                      [(-.1 / pw, -.1 / ph), (1 + .1 / pw, -.1 / ph), (1 + .1 / pw, 1 + .1 / ph), (-.1 / pw, 1 + .1 / ph)]), M['canvas'])
    asset.add(rect_sweep(hw + .25, hh + .25, [(0, mz), (mat + .25 - .12, mz), (mat + .25, pz)]), M['matboard'])
    f = moulding
    if style == 'gilt':
        # A swept gilt moulding, plain: a cove, a raised torus and a sight edge.
        prof = [(0, 0), (0, .8), (.08 * f, 1.0), (.22 * f, 1.1), (.36 * f, 1.02), (.48 * f, 1.26), (.62 * f, 1.42), (.76 * f, 1.36), (.86 * f, 1.12),
                (.92 * f, 1.06), (.97 * f, .86), (f, .68), (f + .02, mz + .02)]
        asset.add(rect_sweep(hw + f, hh + f, [(d, z) for d, z in prof]), M['gilt'])
    else:
        # Dark walnut with a rounded top, and a gilt slip between it and the mat.
        prof = [(0, 0), (0, .9), (.1 * f, 1.08), (.3 * f, 1.18), (.55 * f, 1.12), (.75 * f, .98), (.84 * f, .9), (.84 * f, .72)]
        asset.add(wd(rect_sweep(hw + f, hh + f, prof)), M['dark'])
        slip = [(.84 * f, .72), (.88 * f, .78), (.95 * f, .74), (f, .6), (f + .02, mz + .02)]
        asset.add(rect_sweep(hw + f, hh + f, slip), M['gilt'])
    return asset.finish(angle=36, uv=True)


# ---------------------------------------------------------------- the coffee corner

# Where the cezves hang under the coffee shelf (x, along the cabinet); room.js hangs them there.
HOOKS = (-9.0, -3.0, 3.0, 9.0)


def coffee_corner():
    """A walnut cabinet with a marble top against the wall, Iznik tiles behind it, and a shelf above with a
    brass gallery and hooks for the cezves. Origin on the floor at the middle of the footprint; the wall is at
    z = -5 and the front faces +z."""
    asset = Asset('CoffeeCorner')
    wood, brass = M['dark'], M['brass']
    asset.add(wbox(29.0, 1.2, 9.2, .06, 1), wood, at=(0, .6, -.4))
    asset.add(wbox(30.0, 20.4, 10.0, .1, 2), wood, at=(0, 11.4, 0))
    asset.add(wbox(30.4, .5, 10.3, .14, 2), wood, at=(0, 21.4, .1))
    for i, x in enumerate((-7.2, 7.2)):
        slab = cut(box(13.8, 13.2, .3, .07, 1), transform(box(11.6, 11.0, .4), at=(0, 0, .25)))
        asset.add(wd(slab, 'y'), wood, at=(x, 8.4, 5.12))
        asset.add(wd(frustum(11.3, 10.7, 9.9, 9.3, .14), 'y'), wood, at=(x, 8.4, 5.14))
        asset.add(knob(), brass, at=(x + (5.9 if i == 0 else -5.9), 9.2, 5.25))
        asset.add(wbox(13.8, 4.9, .3, .07, 1), wood, at=(x, 18.1, 5.12))
        asset.add(wd(frustum(12.7, 3.9, 12.1, 3.3, .08)), wood, at=(x, 18.1, 5.25))
        asset.add(knob(.75), brass, at=(x, 18.1, 5.3))
    # The marble top, its front edge rounded over.
    top = box(31.2, .9, 10.9, .3, 3)
    top.normal_update()
    asset.add(uv_box(top, 1 / 32, 'x'), M['marble'], at=(0, 22.1, .3))
    # Iznik tiles from the marble up, 8 by 4, with a cobalt trim along the top and down the sides.
    tiles = box(28.0, 14.0, .2)
    tiles.normal_update()
    asset.add(uv_box(tiles, 1 / 3.5, 'x'), M['tile'], at=(0, 29.55, -4.9))
    asset.add(transform(box(28.7, .55, .45, .14, 2), at=(0, 36.8, -4.78)), M['trim'])
    for side in (-1, 1):
        asset.add(transform(box(.45, 14.1, .42, .14, 2), at=(side * 14.2, 29.5, -4.79)), M['trim'])
    # The shelf on two carved brackets, a brass gallery along its front, hooks underneath.
    asset.add(wbox(28.0, .7, 4.6, .14, 2), wood, at=(0, 40.2, -2.7))
    asset.add(wbox(28.4, .3, 4.8, .12, 2), wood, at=(0, 39.75, -2.62))
    bracket = [(0, 0), (3.6, 0), (3.6, .35), (2.9, .5), (2.2, .95), (1.5, 1.7), (.95, 2.2), (.5, 2.35), (0, 2.35)]
    for x in (-11.5, 11.5):
        part = transform(prism([(z, -y) for z, y in bracket], .5), at=(0, 0, -.25))
        transform(part, rot=(0, -pi / 2, 0))
        asset.add(wd(bevel(part, .05, 1), 'y'), wood, at=(x, 39.6, -4.98))
    for x in (-13.4, -6.7, 0, 6.7, 13.4):
        asset.add(cylinder(.07, .07, 1.2, 8), brass, at=(x, 41.15, -.7))
        asset.add(sphere(.12, 10, 6), brass, at=(x, 41.8, -.7))
    asset.add(transform(cylinder(.07, .07, 26.8, 10), at=(0, 41.6, -.7), rot=(0, 0, pi / 2)), brass)
    for x in HOOKS:
        hook = spline([(x, 39.56, -.9), (x, 38.95, -.9), (x, 38.5, -.75), (x, 38.45, -.4), (x, 38.65, -.2)], 4)
        asset.add(tube(hook, .07, 8), brass, soft=True)
        asset.add(transform(cylinder(.22, .22, .1, 12), at=(x, 39.55, -.9)), brass)
    return asset.finish(angle=40, weighted=True, uv=True)


def cezve():
    """A copper cezve: a wide base narrowing to the neck, a flared lip with a pouring spout, tinned inside,
    and a long brass handle. Origin under the middle of the base; the handle points to -z, the spout to +x."""
    asset = Asset('Cezve')
    outer = spline([(.95, .04), (.98, .3), (.9, .8), (.72, 1.3), (.68, 1.5), (.74, 1.68), (.82, 1.78)], 5)
    lip = [(.82, 1.78), (.81, 1.82), (.78, 1.82)]
    inner = [(r - .05, y) for r, y in reversed(outer[2:])]
    shell = lathe([(0, 0), (.9, 0), (.95, .04)] + outer[1:], 40)
    rim = lathe(lip, 40)
    tin = lathe([lip[-1]] + inner + [(.84, .12), (0, .1)], 40)
    # The spout: the lip pulled out and down toward +x.
    for part in (shell, rim, tin):
        for vert in part.verts:
            r = math.hypot(vert.co.x, vert.co.z)
            if vert.co.y > 1.45 and r > 1e-6 and vert.co.x > 0:
                k = max(0, (vert.co.x / r - .82) / .18) ** 2 * (vert.co.y - 1.45) / .37
                vert.co.x += .26 * k
                vert.co.y -= .05 * k
    asset.add(shell, M['copper'])
    asset.add(rim, M['tin'])
    asset.add(tin, M['tin'])
    path = [(0, 1.32, -.6), (0, 1.5, -1.4), (0, 1.95, -3.2), (0, 2.12, -3.9)]
    asset.add(transform(tube(spline(path, 4), lambda t: .1 - .03 * t, 10), scale=(1.25, 1, 1)), M['brass'], soft=True)
    asset.add(transform(cylinder(.22, .22, .08, 14), at=(0, 2.16, -4.05), rot=(-.25, 0, 0)), M['brass'])
    asset.add(transform(box(.28, .55, .5, .06, 1), at=(0, 1.3, -.72)), M['brass'])
    return asset.finish(angle=50)


def coffee_grinder():
    """A Turkish brass coffee mill: a tall turned cylinder with bands, a cap, and the crank on top."""
    asset = Asset('CoffeeGrinder')
    body = [(0, 0), (.58, 0), (.62, .06), (.62, .3), (.56, .36), (.56, 3.2), (.62, 3.26), (.62, 3.5), (.56, 3.56), (.56, 4.7), (.64, 4.76), (.64, 4.96), (.5, 5.02)]
    asset.add(lathe(fillet(body, .02, 1), 36), M['brass'])
    for y in (.9, 1.6, 2.3, 4.1):
        asset.add(transform(torus(.565, .028, 36, 6), at=(0, y, 0), rot=(pi / 2, 0, 0)), M['brass'])
    cap = fillet([(0, 4.98), (.5, 4.98), (.46, 5.2), (.3, 5.36), (.12, 5.42), (.1, 5.7), (0, 5.72)], .03, 2)
    asset.add(lathe(cap, 28), M['brass'])
    arm = transform(tube([(0, 0, 0), (.6, .06, 0), (1.6, .14, 0), (2.5, .16, 0)], .07, 8), scale=(1, .6, 1.7))
    asset.add(arm, M['brass'], at=(0, 5.66, 0), soft=True)
    asset.add(transform(lathe(fillet([(0, 0), (.16, 0), (.2, .25), (.16, .7), (.2, .95), (0, 1.05)], .04, 2), 14), at=(2.5, 5.74, 0)), M['ebony'], soft=True)
    return asset.finish(angle=45)


def coffee_tin():
    """A tinned copper canister for the ground coffee, with a domed lid and a turned knob."""
    asset = Asset('CoffeeTin')
    body = [(0, 0), (.98, 0), (1.02, .05), (1.02, 2.2), (.96, 2.24)]
    asset.add(lathe(fillet(body, .03, 1), 40), M['copper'])
    for y in (.35, 1.9):
        asset.add(transform(torus(1.02, .035, 40, 6), at=(0, y, 0), rot=(pi / 2, 0, 0)), M['brass'])
    lid = fillet([(0, 2.18), (1.06, 2.18), (1.08, 2.38), (.9, 2.6), (.5, 2.76), (.18, 2.8), (.14, 2.95), (0, 2.96)], .04, 2)
    asset.add(lathe(lid, 40), M['copper'])
    asset.add(transform(sphere(.2, 14, 8, scale=(1, .9, 1)), at=(0, 3.06, 0)), M['brass'])
    return asset.finish(angle=45)


SAND_Y = 3.0


def sand_stove():
    """A kum ocağı: a hammered copper basin of hot sand on a turned brass stand, where cezves are nestled to
    brew. Origin on the counter under the middle; the sand lies at SAND_Y."""
    asset = Asset('SandStove')
    stand = fillet([(0, 0), (2.5, 0), (2.6, .12), (2.4, .3), (1.6, .5), (1.0, .9), (.9, 1.4), (1.3, 1.7), (2.6, 1.85), (2.6, 2.0), (0, 2.0)], .06, 2)
    asset.add(lathe(stand, 40), M['brass'])
    basin = spline([(2.5, 1.95), (3.2, 2.15), (3.55, 2.6), (3.65, 3.1)], 4)
    shell = lathe([(0, 1.95)] + basin + [(3.75, 3.15), (3.75, 3.25), (3.6, 3.22)] + [(r - .08, y) for r, y in reversed(basin[2:])] + [(0, 2.3)], 64)
    # Hammer marks: the copper dented a little, here and there.
    rng = random.Random(4)
    dents = [(rng.uniform(0, TAU), rng.uniform(2.1, 3.05)) for _ in range(70)]
    for vert in shell.verts:
        r = math.hypot(vert.co.x, vert.co.z)
        if r < 2.4 or vert.co.y > 3.12:
            continue
        a = math.atan2(vert.co.x, vert.co.z)
        k = sum(max(0, 1 - (((a - da + pi) % TAU - pi) * r / .32) ** 2 - ((vert.co.y - dy) / .32) ** 2) for da, dy in dents)
        scale = 1 - .012 * min(1, k)
        vert.co.x *= scale
        vert.co.z *= scale
    asset.add(shell, M['copper'])
    asset.add(lathe([(3.56, SAND_Y - .02), (2.6, SAND_Y + .05), (1.2, SAND_Y + .12), (0, SAND_Y + .14)], 64), M['sand'])
    for k in range(3):
        a = TAU * k / 3 + pi / 6
        asset.add(transform(sphere(.22, 12, 8), at=(sin(a) * 3.7, 3.2, cos(a) * 3.7)), M['brass'])
    return asset.finish(angle=45)



def coat_stand():
    """A bentwood coat stand: four curved legs, a turned pole, a ring for umbrellas and two tiers of hooks,
    with a red fez on one of them."""
    asset = Asset('CoatStand')
    wood = M['chair']
    pole = fillet([(0, 1.2), (.62, 1.2), (.62, 2.6), (.42, 3.0), (.36, 44.0), (.5, 44.4), (.52, 45.0), (.3, 45.6), (0, 45.8)], .08, 2)
    asset.add(wl(lathe(pole, 16)), wood)
    for k in range(4):
        a = TAU * k / 4 + pi / 4
        leg = spline([(0, 8.0, .25), (0, 4.0, .9), (0, 1.5, 2.2), (0, .3, 3.6), (0, .22, 4.0)], 5)
        asset.add(transform(wd(tube(leg, lambda t: .3 - .08 * t, 8)), rot=(0, a, 0)), wood, soft=True)
        asset.add(transform(sphere(.26, 10, 6, scale=(1, .6, 1)), at=(sin(a) * 4.02, .16, cos(a) * 4.02)), M['brass'])
    ring = transform(torus(2.4, .16, 32, 8), at=(0, 9.0, 0), rot=(pi / 2, 0, 0))
    asset.add(wd(ring), wood, soft=True)
    for k in range(4):
        a = TAU * k / 4 + pi / 4
        asset.add(transform(wd(tube(spline([(0, 9.0, .3), (0, 9.0, 1.4), (0, 9.0, 2.3)], 3), .1, 6)), rot=(0, a, 0)), wood, soft=True)
    for tier, (y, count, reach, start) in enumerate(((42.6, 4, 2.6, 0), (39.6, 4, 2.0, pi / 4))):
        for k in range(count):
            a = start + TAU * k / count
            hook = spline([(0, y, .2), (0, y + .2, 1.2), (0, y + 1.0, reach * .85), (0, y + 2.0, reach), (0, y + 2.4, reach * .8)], 4)
            asset.add(transform(wd(tube(hook, lambda t: .17 - .06 * t, 8)), rot=(0, a, 0)), wood, soft=True)
            asset.add(transform(sphere(.17, 10, 6), at=(sin(a) * reach * .8, y + 2.45, cos(a) * reach * .8)), wood, soft=True)
    # A fez perched on the top of the pole, its tassel down one side.
    fez = lathe(fillet([(0, 0), (1.02, 0), (1.02, .1), (.86, 1.55), (.82, 1.62), (0, 1.62)], .05, 2), 32)
    asset.add(fez, M['fez'], at=(0, 44.6, 0), soft=True)
    tassel = spline([(0, 46.24, 0), (.45, 46.27, .1), (.84, 46.15, .2), (.95, 45.6, .25), (.98, 44.95, .25)], 4)
    asset.add(tube(tassel, .05, 6), M['tassel'], soft=True)
    asset.add(transform(cylinder(.12, .2, .8, 10), at=(.98, 44.6, .25)), M['tassel'], soft=True)
    return asset.finish(angle=40, weighted=True, uv=True)


def wall_sconce():
    """A brass wall light: a round back plate, a curved arm, a frosted tulip shade. Origin on the wall at the
    plate's centre, facing +z."""
    asset = Asset('WallSconce')
    brass = M['brass']
    plate = fillet([(0, 0), (.9, 0), (.9, .12), (.7, .24), (.3, .34), (0, .36)], .03, 2)
    asset.add(transform(lathe(plate, 28), rot=(pi / 2, 0, 0)), brass)
    arm = spline([(0, 0, .3), (0, -.4, 1.4), (0, .2, 2.6), (0, 1.3, 3.1), (0, 2.2, 3.15)], 6)
    asset.add(tube(arm, .13, 10), brass, soft=True)
    cup = fillet([(0, 2.15), (.36, 2.15), (.42, 2.5), (.3, 2.62), (0, 2.62)], .03, 1)
    asset.add(lathe(cup, 18), brass, at=(0, 0, 3.15))
    shade = spline([(.32, 2.55), (.9, 2.95), (1.35, 3.7), (1.5, 4.5), (1.62, 4.7)], 4)
    inside = [(r - .05, y + .02) for r, y in reversed(shade)]
    asset.add(lathe([(0, 2.5)] + shade + [(1.6, 4.76)] + inside + [(0, 2.6)], 32), M['sconce'], at=(0, 0, 3.15), soft=True)
    return asset.finish(angle=40)


# ---------------------------------------------------------------- the ceiling

# The room's half width and depth (ROOM in room.js): the cornice runs round its walls.
ROOM_X, ROOM_Z = 62.0, 58.0
# The moulded panel on the ceiling: its half sizes.
PANEL_X, PANEL_Z = 49.0, 45.0


def ceiling_part(bm):
    """A part swept in the xy plane facing +z, turned to hang from the ceiling (y = 0) facing down."""
    return transform(bm, rot=(pi / 2, 0, 0))


def cornice():
    """The crown moulding where the walls meet the ceiling: a bead and fascia on the wall, an ogee, a drip and a
    deep cove up to the ceiling, mitred in the four corners. Origin at the middle of the ceiling."""
    asset = Asset('Cornice')
    profile = ([(0, 4.4), (.22, 4.4)] + spline([(.22, 4.4), (.33, 4.32), (.38, 4.2), (.33, 4.08), (.22, 4.0)], 3)[1:] + [(.22, 3.6), (.42, 3.55)]
               + spline([(.42, 3.55), (.9, 3.35), (1.25, 2.95), (1.45, 2.6), (1.75, 2.35), (2.2, 2.2)], 4)[1:] + [(2.36, 2.2), (2.36, 1.98), (2.5, 1.98)]
               + spline([(2.5, 1.98), (2.75, 1.6), (3.2, 1.15), (3.6, .66), (3.85, .32), (3.95, .14)], 4)[1:] + [(4.25, .14), (4.25, 0)])
    asset.add(ceiling_part(rect_sweep(ROOM_X, ROOM_Z, profile)), M['ceiling'])
    return asset.finish(angle=30, uv=True)


def ceiling_frame():
    """A moulded panel on the ceiling: a bead-and-ogee frame round the middle of the room."""
    asset = Asset('CeilingFrame')
    profile = spline([(0, 0), (.06, .12), (.18, .2), (.32, .25), (.46, .36), (.6, .45), (.7, .47), (.8, .45), (.94, .36), (1.08, .25), (1.22, .2), (1.34, .12), (1.4, 0)], 2)
    asset.add(ceiling_part(rect_sweep(PANEL_X, PANEL_Z, profile)), M['ceiling'])
    return asset.finish(angle=30, uv=True)


def ceiling_rose():
    """A plaster rose round the lamp: a ring of acanthus leaves with beads between them, an egg-and-dart ring,
    a beaded rim, and a plain middle where the lamp's canopy sits. Origin on the ceiling at its centre, hanging
    down (-y)."""
    asset = Asset('CeilingRose')
    plaster = M['ceiling']
    outline = (spline([(2.3, -.15), (2.5, -.32), (2.85, -.46), (3.2, -.4), (3.4, -.3)], 3)
               + spline([(3.4, -.3), (4.6, -.36), (5.9, -.44)], 3)[1:]
               + spline([(5.9, -.44), (6.4, -.56), (6.9, -.66), (7.3, -.6), (7.6, -.42), (7.85, -.32), (8.15, -.4), (8.4, -.32), (8.55, -.14), (8.6, 0)], 3)[1:])
    asset.add(lathe([(0, -.15)] + outline + [(0, 0)], 96), plaster)
    # Sixteen acanthus leaves, broad at the middle of the rose and pointed outward, their tips curling down
    # from the ceiling, each with a raised midrib.
    def leaf(i, a):
        blade = sphere(1, 18, 8, scale=(.78, .2, 1.45))
        for vert in blade.verts:
            t = (vert.co.z + 1.45) / 2.9
            vert.co.x *= 1.2 - .95 * t ** 1.5
            vert.co.y -= .22 * t * t
        rib = tube(spline([(0, -.17, -1.2), (0, -.2, 0), (0, -.36, 1.25)], 4), lambda t: .1 - .06 * t, 6)
        return join(blade, rib)
    asset.add(radial(lambda i, a: transform(leaf(i, a), at=(0, -.4, 4.55)), 16), plaster, soft=True)
    asset.add(radial(lambda i, a: transform(sphere(.26, 12, 6), at=(0, -.5, 6.15)), 16, start=TAU / 32), plaster, soft=True)
    asset.add(radial(lambda i, a: transform(sphere(.2, 10, 6, scale=(1, .8, 1.4)), at=(0, -.58, 7.45)), 32), plaster, soft=True)
    return asset.finish(angle=40)


BUILDERS = [('Table', table), ('Chair', chair), ('PendantLamp', pendant), ('StandingLamp', standing), ('Sideboard', sideboard),
            ('PictureFrame', picture_frame), ('Bookcase', bookcase),
            ('Book_A', lambda: book('Book_A', .06, [(-.3, .035), (0, .035), (.3, .035)])),
            ('Book_B', lambda: book('Book_B', .035, [(-.4, .03), (.4, .03)], label=True)),
            ('Book_C', lambda: book('Book_C', .02, [(-.44, .05), (.44, .05)])),
            ('Plant', plant), ('WindowUnit', window_unit), ('WallPanel', wall_panel), ('Door', door)]
BUILDERS += [(spec[0], lambda spec=spec: painting(*spec)) for spec in PAINTINGS]
BUILDERS += [('CoffeeCorner', coffee_corner), ('Cezve', cezve), ('CoffeeGrinder', coffee_grinder), ('CoffeeTin', coffee_tin),
             ('SandStove', sand_stove), ('CoatStand', coat_stand), ('WallSconce', wall_sconce),
             ('Cornice', cornice), ('CeilingFrame', ceiling_frame), ('CeilingRose', ceiling_rose)]
# The marble and the tiles are painted here (numpy) and travel in the .glb as textures.
M['marble'] = material('Marble', '#ffffff', roughness=.16, coat=.6, coat_roughness=.08, texture=marble_image())
M['tile'] = material('IznikTile', '#ffffff', roughness=.12, coat=.85, coat_roughness=.04, texture=iznik_tile())
for name, build in BUILDERS:
    if wanted(name):
        build()

failures = review()
if failures:
    print('QA FAILED:', ', '.join(failures))
if not option('--only'):
    export('room.glb')
