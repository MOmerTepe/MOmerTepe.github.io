"""Build assets/models/tableset.glb: what lies on the table besides the pieces.

  blender --background --factory-startup --python tools/build_tableset.py -- [--qa <dir>] [--shots <dir>]

- BoardFrame: the lacquered frame round the board with its brass corners. Origin at the board's centre on the
  table; the board itself (12.2 square, 0.1 thick) and its print stay in code.
- BankBox: the banker's tray (4.76 x 2.76). Origin at its centre on the table, the note slots along -z.
- TeaSaucer (with spoon and sugar) and TeaGlass: the tea at every place, in the tea set's own units (the game
  draws it at 0.62). The glass is a separate model so it can be lifted; its origin is the foot of the glass, which
  stands in the saucer's well at WELL. GLASS_INSIDE in room.js is the inside of the glass (the build prints it).
- CoffeeSaucer (with a piece of lokum) and CoffeeCup: Turkish coffee in place of the tea, in the same units; the
  cup lifts like the glass and stands at CUP_WELL. CUP_INSIDE in room.js is its inside (printed too).
- Teapot and TeaTray: the double pot and the chased brass tray on the sideboard, in room units.
The saucers' and the cup's painted bands and the tray's chasing are textures made here (numpy), mapped from above
(saucers, tray) or round the side (cup).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from modelkit import *  # noqa: E402,F403

start()
WOOD, WOOD_NORMAL = wood_images()
M = dict(
    lacquer=material('Lacquer', '#16283a', roughness=.3, coat=.8, coat_roughness=.18),
    brass=material('Brass', '#c9a24a', metallic=.9, roughness=.3),
    wood=material('BoxWood', '#6b4630', roughness=.42, coat=.5, coat_roughness=.3, texture=WOOD, normal=WOOD_NORMAL, normal_strength=.7),
    baize=material('Baize', '#1f3a34', roughness=1),
    card=material('Card', '#efe8d8', roughness=.8),
    porcelain=material('Porcelain', '#f6f2e8', roughness=.18, coat=.8, coat_roughness=.06),
    gold=material('Gold', '#d9b25c', metallic=1, roughness=.22),
    glass=material('Glass', '#eaf3f5', roughness=.03, coat=1, coat_roughness=.03, alpha=.3, double_sided=True),
    steel=material('Steel', '#c9ccd0', metallic=.95, roughness=.16),
    sugar=material('Sugar', '#fbfaf6', roughness=.85),
    bakelite=material('Bakelite', '#1c1c1e', roughness=.38, coat=.3),
    lokum=material('Lokum', '#efbfca', roughness=.92),
    plate=material('PlateCard', '#f4efe2', roughness=.6),
)


def sweep_closed(rings):
    """Skin a closed loop of rings (each a closed outline of the same length)."""
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    count = len(rows[0])
    for i, a in enumerate(rows):
        b = rows[(i + 1) % len(rows)]
        for k in range(count):
            bm.faces.new((a[k], a[(k + 1) % count], b[(k + 1) % count], b[k]))
    return outward(bm)


def lathe_runs(asset, profile, runs, seg, at=None):
    """Spin one outline as several strips, each with its own material. runs: [(first index, material)]."""
    for n, (first, mat) in enumerate(runs):
        last = runs[n + 1][0] if n + 1 < len(runs) else len(profile) - 1
        asset.add(lathe(profile[first:last + 1], seg), mat, at=at)


# ------------------------------------------------------------------ the board's frame

def board_frame():
    asset = Asset('BoardFrame')
    half = 6.1
    # The rail in section: (distance out from the board's edge, height above the table).
    rail = fillet([(0, 0), (.34, 0), (.34, .05), (.326, .064), (.32, .092), (.3, .118), (.276, .128), (.268, .16), (.075, .16), (.05, .153), (.018, .13), (0, .118)], .008, 2, keep=(1,))
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    asset.add(sweep_closed([[(sx * (half + d), y, sz * (half + d)) for d, y in rail] for sx, sz in corners]), M['lacquer'])
    # A brass bead let into the top, along the inner edge.
    bead = [(.1 + .014 * cos(TAU * k / 8), .16 + .011 * sin(TAU * k / 8)) for k in range(8)]
    asset.add(sweep_closed([[(sx * (half + d), y, sz * (half + d)) for d, y in bead] for sx, sz in corners]), M['brass'])
    # Brass corner pieces: three identical square plates in an L, one over the mitre and one along each rail, set edge to
    # edge with a hairline seam, all the same height, each with one rivet domed at its centre.
    plate, seam, top, thick = .42, .006, .19, .178
    for sx, sz in corners:
        cx, cz = sx * (half + .17), sz * (half + .17)
        for px, pz in ((cx, cz), (cx - sx * (plate + seam), cz), (cx, cz - sz * (plate + seam))):
            asset.add(box(plate, thick, plate, .03, 3), M['brass'], at=(px, top - thick / 2, pz))
            asset.add(sphere(.03, 12, 6, scale=(1, .5, 1)), M['brass'], at=(px, top, pz))
    return asset.finish(angle=40, weighted=True)


# ------------------------------------------------------------------ the banker's box

def bank_box():
    asset = Asset('BankBox')
    w, d, t, h, s = 4.76, 2.76, .08, .24, 1 / 3.2
    def plank(size, at, grain, bevel_size=.014):
        part = transform(box(*size, bevel_size, 2), at=at)
        asset.add(uv_box(part, s, grain), M['wood'])
    plank((w + .05, .08, d + .05), (0, .04, 0), 'x', .02)
    for side in (-1, 1):
        plank((w, h - .04, t), (0, h / 2 + .02, side * (d / 2 - t / 2)), 'x', .022)
        plank((t, h - .04, d - 2 * t), (side * (w / 2 - t / 2), h / 2 + .02, 0), 'z', .017)
    plank((w - 2 * t, .16, .06), (0, .12, -.37), 'x', .018)
    plank((.06, .16, 1.64), (.5, .12, .48), 'z', .018)
    # Dividers between the notes, scooped so a finger can get under a stack.
    for i in range(1, 7):
        divider = box(.05, .14, .9, .012, 2)
        scoop = transform(cylinder(.62, .62, .3, 40), at=(0, .07 + .62 - .075, 0), rot=(0, 0, pi / 2))
        part = transform(cut(divider, scoop), at=(-2.28 + i * (4.56 / 7), .11, -.85))
        asset.add(uv_box(part, s, 'z'), M['wood'])
    asset.add(box(w - 2 * t - .01, .01, d - 2 * t - .01), M['baize'], at=(0, .083, 0))
    # Brass at the corners, and a label holder on the side that faces the players.
    for sx in (-1, 1):
        for sz in (-1, 1):
            asset.add(box(.34, .1, .016, .005, 1), M['brass'], at=(sx * (w / 2 - .16), .17, sz * (d / 2 + .004)))
            asset.add(box(.016, .1, .32, .005, 1), M['brass'], at=(sx * (w / 2 + .004), .17, sz * (d / 2 - .17)))
            for along in (.07, .25):
                asset.add(sphere(.014, 10, 5, scale=(1, 1, .6)), M['brass'], at=(sx * (w / 2 - along), .17, sz * (d / 2 + .012)))
                asset.add(sphere(.014, 10, 5, scale=(.6, 1, 1)), M['brass'], at=(sx * (w / 2 + .012), .17, sz * (d / 2 - along)))
    z = d / 2
    asset.add(box(.82, .084, .006), M['card'], at=(0, .125, z + .003))
    for y in (.07, .18):
        asset.add(box(.9, .022, .016, .004, 1), M['brass'], at=(0, y, z + .008))
    for x in (-.44, .44):
        asset.add(box(.022, .084, .014, .004, 1), M['brass'], at=(x, .125, z + .007))
    return asset.finish(angle=40, weighted=True, uv=True)


# ------------------------------------------------------------------ painted decoration (textures made here)

def _canvas(size, color):
    import numpy as np
    return np.ones((size, size, 3)) * np.array(_srgb(color))


def _srgb(color):
    value = int(color.lstrip('#'), 16)
    return ((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255


def _paint(canvas, cover, color):
    """Lay a colour over the canvas where cover (0..1) says."""
    import numpy as np
    cover = np.clip(cover, 0, 1)[..., None]
    canvas[:] = canvas * (1 - cover) + np.array(_srgb(color)) * cover


def _ink(distance, pixel):
    """Antialiased coverage of a shape from its signed distance (inside < 0), in the same units as pixel."""
    import numpy as np
    return np.clip(.5 - distance / pixel, 0, 1)


def _ellipse(x, y, cx, cy, rx, ry, turn=0):
    import numpy as np
    c, s = cos(turn), sin(turn)
    dx, dy = x - cx, y - cy
    u, v = dx * c + dy * s, -dx * s + dy * c
    return (np.sqrt((u / rx) ** 2 + (v / ry) ** 2) - 1) * min(rx, ry)


def _tulip(x, y, k):
    """A tulip pointing up +y, its cup at the origin, k across: the signed distance to its outline."""
    import numpy as np
    cup = np.minimum.reduce([_ellipse(x, y, 0, 0, .5 * k, .62 * k), _ellipse(x, y, -.3 * k, .38 * k, .2 * k, .55 * k, .42),
                             _ellipse(x, y, .3 * k, .38 * k, .2 * k, .55 * k, -.42), _ellipse(x, y, 0, .4 * k, .2 * k, .6 * k)])
    stem = np.maximum(np.abs(x) - .06 * k, np.abs(y + 1.05 * k) - .5 * k)
    leaves = np.minimum(_ellipse(x, y, -.32 * k, -1.08 * k, .1 * k, .42 * k, .75), _ellipse(x, y, .32 * k, -1.08 * k, .1 * k, .42 * k, -.75))
    return np.minimum.reduce([cup, stem, leaves])


def _polar(size, extent):
    """Pixel centres of a top-down texture laid out by uv_planar(part, extent): x, z, radius and angle."""
    import numpy as np
    col, row = np.meshgrid(np.arange(size) + .5, np.arange(size) + .5)
    x, z = (col / size - .5) * extent, (.5 - row / size) * extent
    return np.hypot(x, z), np.arctan2(x, z)


def _around(r, angle, count, rc):
    """Local coordinates within one of count repeats round a ring of radius rc: along the ring, and outward."""
    import numpy as np
    phase = angle * count / TAU
    return (phase - np.floor(phase) - .5) * TAU * rc / count, r - rc, np.floor(phase)


def _image(name, canvas):
    import numpy as np
    size = canvas.shape[0]
    rgba = np.concatenate([canvas, np.ones((size, canvas.shape[1], 1))], axis=-1)
    return image_from_pixels(name, canvas.shape[1], size, rgba.astype(np.float32).ravel())


def saucer_decal(name, extent, band, lines, motif, ground='#f7f4ec', count=14, size=1024, well=None):
    """The top of a saucer seen from above: a coloured band round the rim with motifs on it, thin lines.
    band = (inner, outer, colour); lines = [(radius, width, colour)]; motif = (kind, colour, second colour)."""
    import numpy as np
    canvas = _canvas(size, ground)
    r, angle = _polar(size, extent)
    px = extent / size
    inner, outer, colour = band
    _paint(canvas, _ink(np.abs(r - (inner + outer) / 2) - (outer - inner) / 2, px), colour)
    rc = (inner + outer) / 2
    s, t, index = _around(r, angle, count * 2, rc)
    kind, first, second = motif
    k = (outer - inner) * .42
    if kind == 'tulip':
        shape = _tulip(s, t + .12 * k, k)
        dots = np.minimum(_ellipse(s, t, 0, .5 * k, .16 * k, .16 * k), _ellipse(s, t, 0, -.5 * k, .16 * k, .16 * k))
        _paint(canvas, _ink(shape, px) * (index % 2 == 0), first)
        _paint(canvas, _ink(dots, px) * (index % 2 == 1), second)
    else:
        # Pointed arches with a dot in each, between little diamonds.
        arch = np.maximum(np.maximum(_ellipse(s, t, -.42 * k, -.2 * k, .9 * k, 1.3 * k), _ellipse(s, t, .42 * k, -.2 * k, .9 * k, 1.3 * k)), -(t + .95 * k))
        hollow = np.maximum(np.maximum(_ellipse(s, t, -.42 * k, -.3 * k, .72 * k, 1.12 * k), _ellipse(s, t, .42 * k, -.3 * k, .72 * k, 1.12 * k)), -(t + .8 * k))
        ring = np.maximum(arch, -hollow)
        diamond = (np.abs(s) + np.abs(t)) - .32 * k
        _paint(canvas, _ink(ring, px) * (index % 2 == 0), first)
        _paint(canvas, _ink(_ellipse(s, t, 0, -.25 * k, .2 * k, .2 * k), px) * (index % 2 == 0), first)
        _paint(canvas, _ink(diamond, px) * (index % 2 == 1), second)
    for radius, width, colour in lines:
        _paint(canvas, _ink(np.abs(r - radius) - width / 2, px), colour)
    if well:
        _paint(canvas, _ink(np.abs(r - well[0]) - well[1] / 2, px), well[2])
    return _image(name, canvas)


def cup_decal(name, size=1024):
    """The outside of a coffee cup, unrolled: u goes round, v goes up from the foot to the rim. A cobalt band
    with gilt tulips in arches, gold lines above and below it and round the foot."""
    import numpy as np
    w, h = size, size // 2
    canvas = np.ones((h, w, 3)) * np.array(_srgb('#f7f4ec'))
    col, row = np.meshgrid(np.arange(w) + .5, np.arange(h) + .5)
    # Work in units where the cup is about 4.9 round and 1.55 tall, so shapes are not stretched.
    u, v = col / w * 4.9, row / h * 1.55
    px = 4.9 / w
    lo, hi = .9, 1.36
    band = np.abs(v - (lo + hi) / 2) - (hi - lo) / 2
    _paint(canvas, _ink(band, px), '#1f3f8f')
    count = 8
    cell = 4.9 / count
    s = (u / cell - np.floor(u / cell) - .5) * cell
    t = v - (lo + hi) / 2
    k = (hi - lo) * .42
    arch = np.maximum(np.maximum(_ellipse(s, t, -.4 * k, -.25 * k, .95 * k, 1.25 * k), _ellipse(s, t, .4 * k, -.25 * k, .95 * k, 1.25 * k)), -(t + .9 * k))
    hollow = np.maximum(np.maximum(_ellipse(s, t, -.4 * k, -.33 * k, .8 * k, 1.1 * k), _ellipse(s, t, .4 * k, -.33 * k, .8 * k, 1.1 * k)), -(t + .78 * k))
    _paint(canvas, _ink(np.maximum(arch, -hollow), px), '#d9b45c')
    _paint(canvas, _ink(_tulip(s, t + .05 * k, .55 * k), px), '#e7c87a')
    gap = (u / cell + .5) - np.floor(u / cell + .5) - .5
    _paint(canvas, _ink(np.abs(gap * cell) + np.abs(t) - .16 * k, px), '#d9b45c')
    for y, width in ((lo - .035, .022), (hi + .035, .022), (.17, .02)):
        _paint(canvas, _ink(np.abs(v - y) - width / 2, px), '#c9a24a')
    rgba = np.concatenate([canvas, np.ones((h, w, 1))], axis=-1)
    return image_from_pixels(name, w, h, rgba.astype(np.float32).ravel())


def engraving(name, extent, size=1024):
    """Chased brass, seen from above: a rosette in the middle, rings, a band of scrolls and leaves. Returns the
    colour (dark in the cuts) and the normal map."""
    import numpy as np
    r, angle = _polar(size, extent)
    px = extent / size
    cut = np.zeros_like(r)

    def line(distance, width):
        cut[:] = np.maximum(cut, _ink(np.abs(distance) - width / 2, px))

    for radius in (.55, 1.55, 1.7, 2.9, 3.05, 4.25, 4.4):
        line(r - radius, .035)
    # The rosette: twelve petals, and a smaller eight-petalled star inside them.
    line(r - 1.4 * (.45 + .55 * np.abs(np.cos(angle * 6))), .045)
    line(r - .95 * (.5 + .5 * np.abs(np.cos(angle * 4 + .4))), .04)
    # A scroll running round between the rings, with a leaf off every crest.
    rc = 2.3
    line(r - (rc + .38 * np.sin(angle * 18)), .045)
    s, t, index = _around(r, angle, 18, rc)
    line(_ellipse(s, t, 0, .4 + .02, .13, .26), .03)
    line(_ellipse(s, t, 0, -.4 - .02, .13, .26), .03)
    # Little arches all round the outer band.
    s, t, _ = _around(r, angle, 36, 3.65)
    line(np.maximum(_ellipse(s, t, 0, -.1, .26, .45), -t - .4), .035)
    line(_ellipse(s, t, 0, .05, .06, .06), .03)
    height = -cut
    blur = height.copy()
    for _ in range(2):
        blur = (blur + np.roll(blur, 1, 0) + np.roll(blur, -1, 0) + np.roll(blur, 1, 1) + np.roll(blur, -1, 1)) / 5
    dx = (np.roll(blur, -1, 1) - np.roll(blur, 1, 1)) * 2.2
    dy = (np.roll(blur, -1, 0) - np.roll(blur, 1, 0)) * 2.2
    length = np.sqrt(dx * dx + dy * dy + 1)
    nrm = np.stack([-dx / length * .5 + .5, -dy / length * .5 + .5, 1 / length * .5 + .5, np.ones_like(length)], axis=-1)
    tone = 1 - cut * .45
    color = np.stack([tone, tone * .97, tone * .9, np.ones_like(tone)], axis=-1)
    return (image_from_pixels(name, size, size, color.astype(np.float32).ravel()),
            image_from_pixels(name + 'Normal', size, size, nrm.astype(np.float32).ravel(), data=True))


def uv_cylinder(bm, y0, y1):
    """Wrap texture coordinates round a turned part: u goes once round, v runs from y0 to y1."""
    layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        centre = face.calc_center_median()
        base = math.atan2(centre.x, centre.z)
        for loop in face.loops:
            co = loop.vert.co
            angle = math.atan2(co.x, co.z) if math.hypot(co.x, co.z) > 1e-6 else base
            if angle - base > pi:
                angle -= TAU
            elif base - angle > pi:
                angle += TAU
            loop[layer].uv = (angle / TAU + .5, (co.y - y0) / (y1 - y0))
    return bm


def profile_height(profile, radius):
    """The height of a turned surface (a run of (radius, height) points going inward) at a radius."""
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        if min(r0, r1) <= radius <= max(r0, r1) and abs(r1 - r0) > 1e-9:
            return y0 + (y1 - y0) * (radius - r0) / (r1 - r0)
    return profile[-1][1]


def offset_inside(outer, wall, start=0):
    """The inside of a thin wall: each point of an outline moved wall inward along its normal."""
    inner = []
    for i, (r, y) in enumerate(outer):
        if y < start:
            continue
        a, b = Vector(outer[max(0, i - 1)]), Vector(outer[min(len(outer) - 1, i + 1)])
        along = (b - a).normalized()
        inner.append((r - wall * along.y, y + wall * along.x))
    return inner


# ------------------------------------------------------------------ the tea

def decorated_materials():
    """The painted porcelain and the chased brass, whose textures are made here."""
    tea = saucer_decal('T_SaucerTea', 3.1, (1.17, 1.43, '#8e1c22'), [(1.155, .016, '#c9a24a'), (1.445, .014, '#c9a24a')], ('tulip', '#f7efe0', '#d8b45c'),
                       count=12, well=(.8, .016, '#8e1c22'))
    coffee = saucer_decal('T_SaucerCoffee', 3.1, (1.2, 1.42, '#1f3f8f'), [(1.18, .016, '#c9a24a'), (1.435, .014, '#c9a24a')], ('arch', '#d9b45c', '#d9b45c'),
                          count=12, well=(.74, .02, '#1f3f8f'))
    chased, chased_normal = engraving('T_TrayChased', 11.2)
    M['saucer_tea'] = material('SaucerTea', '#ffffff', roughness=.18, coat=.8, coat_roughness=.06, texture=tea)
    M['saucer_coffee'] = material('SaucerCoffee', '#ffffff', roughness=.18, coat=.8, coat_roughness=.06, texture=coffee)
    M['cup'] = material('CupDecor', '#ffffff', roughness=.18, coat=.8, coat_roughness=.06, texture=cup_decal('T_CupCoffee'))
    M['chased'] = material('ChasedBrass', '#c9a24a', metallic=.9, roughness=.32, texture=chased, normal=chased_normal, normal_strength=.8)


# The ince belli glass in profile: a thick foot, a low belly, the slim waist, a long flare to the rim. Measured
# from a 100 ml glass (9.6 cm tall, 5.3 cm across the rim), in the tea set's units. GLASS_INSIDE in room.js is
# its inside, which the tea follows; the build prints it.
GLASS_OUTER = [(.53, 0), (.6, .06), (.66, .25), (.685, .5), (.675, .75), (.62, 1.02), (.545, 1.3), (.5, 1.54), (.515, 1.82), (.575, 2.12), (.65, 2.4), (.715, 2.6)]
GLASS_WALL, GLASS_FLOOR = .034, .2
# Where the glass stands in the saucer's well, and the saucer's top surface (for the spoon).
WELL = .09
SAUCER_TOP = [(1.49, .29), (1.42, .278), (1.2, .218), (1.0, .17), (.86, .13), (.76, .103), (.68, .092), (.6, WELL), (0, WELL)]


def tea_glass():
    asset = Asset('TeaGlass')
    outer = spline(GLASS_OUTER, 5)
    inner = offset_inside(outer, GLASS_WALL, GLASS_FLOOR + .02)
    top = outer[-1]
    lip = [(top[0] + .006, top[1] + .012), (top[0] - .008, top[1] + .022), (top[0] - GLASS_WALL + .002, top[1] + .01)]
    # The underside has a shallow dimple, the floor inside a gentle dish over the thick glass of the foot.
    foot = [(0, .03), (.3, .022), (.46, .006), (.51, 0)]
    floor = [(inner[0][0] - .05, GLASS_FLOOR + .006), (.3, GLASS_FLOOR - .006), (0, GLASS_FLOOR - .01)]
    profile = foot + outer + lip + list(reversed(inner)) + floor
    asset.add(lathe(profile, 48), M['glass'])
    # A gilt line just under the rim.
    def radius(y):
        for (r0, y0), (r1, y1) in zip(outer, outer[1:]):
            if y0 <= y <= y1:
                return r0 + (r1 - r0) * (y - y0) / (y1 - y0)
    band = [(radius(2.49) - .002, 2.49)] + [(radius(y) + .004, y) for y in (2.495, 2.515, 2.535)] + [(radius(2.54) - .002, 2.54)]
    asset.add(lathe(band, 48), M['gold'])
    inside = [(floor[1][0], floor[1][1]), (inner[0][0], inner[0][1])] + inner[2::3]
    print('GLASS_INSIDE = [[0, %.3f], %s]' % (floor[-1][1], ', '.join('[%.3f, %.3f]' % p for p in inside)))
    return asset.finish(angle=50)


def spoon_part(length=2.45, bowl=.68, wide=.4):
    """A Turkish tea spoon along -z from the tip of its bowl (at z = 0): a teardrop bowl, a slender neck
    that widens to a tulip-shaped end, the handle bending up a little."""
    rows = []
    for i in range(13):
        u = i / 12
        half = wide / 2 * (sin(pi * min(1, u * 1.08)) ** .7 if u < .55 else (1 - ((u - .5) / .5) ** 2) ** .5) * (1 - .25 * u)
        half = max(half, .006)
        z = -u * bowl
        row = []
        for j in range(7):
            v = j / 6 * 2 - 1
            row.append((v * half, -.075 * (1 - v * v) * sin(pi * u) ** .8 + .01 * v * v, z))
        rows.append(row)
    bowl_part = grid(rows, thickness=.018)
    neck = []
    for t, w, thick in ((0, .06, .03), (.08, .052, .028), (.35, .06, .026), (.7, .1, .024), (.88, .135, .024), (.96, .12, .024), (1, .07, .022)):
        z = -bowl + .02 - (length - bowl) * t
        y = .006 + .09 * t * t
        neck.append([(x * w / 2, y + c * thick / 2, z) for x, c in ((-1, 1), (-.55, 1.15), (0, 1.25), (.55, 1.15), (1, 1), (1, -1), (0, -1.1), (-1, -1))])
    handle = bevel(loft(neck), .006, 1)
    return join(bowl_part, handle)


def tea_saucer():
    asset = Asset('TeaSaucer')
    underside = [(0, .035), (.62, .035), (.66, .02), (.68, 0), (.8, 0), (.83, .02), (.86, .045), (1.1, .1), (1.3, .17), (1.42, .215), (1.48, .245)]
    rim = [(1.48, .245), (1.505, .262), (1.505, .278), (1.49, .29)]
    asset.add(lathe(underside, 64), M['porcelain'])
    asset.add(lathe(rim, 64), M['gold'])
    asset.add(uv_planar(lathe(SAUCER_TOP, 64), 3.1), M['saucer_tea'])
    # The spoon lies across the saucer beside the glass: its bowl down on the slope, the handle over the rim.
    n = Vector((1.0, 0, -.06)).normalized()
    t = Vector((n.z, 0, -n.x))
    bowl_at, rim_at = n * .98 - t * .7, n * .98 + t * 1.12
    y0 = profile_height(SAUCER_TOP, bowl_at.length) + .084
    tilt = max(0, math.atan2(.29 - y0 - .034, (rim_at - bowl_at).length))
    spoon = transform(transform(spoon_part(), at=(0, 0, .34)), rot=(tilt, 0, 0))
    asset.add(spoon, M['steel'], at=(bowl_at.x, y0, bowl_at.z), rot=(0, math.atan2(-t.x, -t.z), 0), soft=True)
    for x, z, turn2 in ((-.98, .5, .3), (-1.1, .12, 1.05)):
        asset.add(box(.21, .2, .21, .026, 2), M['sugar'], at=(x, profile_height(SAUCER_TOP, math.hypot(x, z)) + .1, z), rot=(0, turn2, 0))
    return asset.finish(angle=45, uv=True)


# ------------------------------------------------------------------ the coffee

# A Turkish coffee cup (fincan, 5.8 cm tall, 6 cm across) in the tea set's units. CUP_INSIDE in room.js is its
# inside, where the coffee and its foam stand; the build prints it.
CUP_OUTER = [(.55, .06), (.6, .14), (.7, .3), (.76, .55), (.78, .85), (.786, 1.2), (.8, 1.45), (.815, 1.55)]
CUP_WALL, CUP_FLOOR = .04, .15
CUP_WELL = .07
CUP_SAUCER_TOP = [(1.5, .25), (1.44, .24), (1.22, .19), (1.0, .14), (.82, .1), (.68, .074), (.6, CUP_WELL), (0, CUP_WELL)]


def coffee_cup():
    asset = Asset('CoffeeCup')
    outer = spline(CUP_OUTER, 4)
    inner = offset_inside(outer, CUP_WALL, .16)
    top = outer[-1]
    lip = [(top[0], top[1]), (top[0] - .005, top[1] + .022), (top[0] - .02, top[1] + .03), (top[0] - CUP_WALL + .004, top[1] + .016)]
    foot = [(0, .045), (.4, .045), (.44, .02), (.47, 0), (.52, 0), (.545, .03), (.55, .06)]
    floor = [(inner[0][0] - .03, CUP_FLOOR + .01), (.4, CUP_FLOOR - .004), (0, CUP_FLOOR - .008)]
    asset.add(lathe(foot, 56), M['porcelain'])
    asset.add(uv_cylinder(lathe(outer, 56), 0, 1.55), M['cup'])
    asset.add(lathe(lip, 56), M['gold'])
    asset.add(lathe([lip[-1]] + list(reversed(inner)) + floor, 56), M['porcelain'])
    # The handle: a ring, flattened sideways, with a little spur on top for the thumb.
    path = spline([(.77, 1.3, 0), (.98, 1.33, 0), (1.12, 1.15, 0), (1.1, .88, 0), (.95, .62, 0), (.74, .55, 0)], 5)
    handle = transform(tube(path, lambda t: .062 - .016 * sin(pi * t), 10), scale=(1, 1, .72))
    spur = transform(sphere(.05, 12, 8, scale=(1.3, .7, .8)), at=(.99, 1.36, 0))
    asset.add(join(handle, spur), M['porcelain'], soft=True)
    inside = [(floor[0][0], floor[0][1])] + inner[::2]
    print('CUP_INSIDE = [[0, %.3f], %s]' % (floor[-1][1], ', '.join('[%.3f, %.3f]' % p for p in inside)))
    return asset.finish(angle=50, uv=True)


def coffee_saucer():
    asset = Asset('CoffeeSaucer')
    underside = [(0, .03), (.56, .03), (.6, .015), (.62, 0), (.74, 0), (.77, .018), (.8, .04), (1.1, .1), (1.32, .162), (1.46, .21), (1.495, .228)]
    rim = [(1.495, .228), (1.515, .242), (1.515, .256), (1.5, .265)]
    asset.add(lathe(underside, 64), M['porcelain'])
    asset.add(lathe(rim, 64), M['gold'])
    asset.add(uv_planar(lathe([(1.5, .265)] + CUP_SAUCER_TOP[1:], 64), 3.1), M['saucer_coffee'])
    # A piece of rose lokum in its sugar dust.
    lump = box(.34, .26, .3, .07, 3)
    for vert in lump.verts:
        vert.co.y *= 1 + .06 * sin(vert.co.x * 9) * cos(vert.co.z * 7)
    at = Vector((-1.08, 0, .32))
    asset.add(lump, M['lokum'], at=(at.x, profile_height(CUP_SAUCER_TOP, at.length) + .125, at.z), rot=(0, .5, 0), soft=True)
    return asset.finish(angle=45, uv=True)


# ------------------------------------------------------------------ the pot and the tray

def kettle(asset, y, s, lid):
    """One pot of the pair: its body, spout and handle, at height y and scale s."""
    place = lambda part: transform(part, at=(0, y, 0), scale=s)
    body = [(0, 0), (1.9, 0), (2.08, .03), (2.18, .1), (2.22, .2), (2.6, .9), (2.74, 1.5), (2.76, 1.62), (2.7, 1.74), (2.48, 2.4), (2.0, 2.95), (1.62, 3.12), (1.56, 3.2), (1.56, 3.32), (1.4, 3.32), (0, 3.32)]
    asset.add(place(lathe(fillet(body[:5], .05, 2, keep=(1,)) + spline(body[4:12], 4)[1:] + fillet(body[11:], .04, 2)[1:], 64)), M['steel'])
    # A raised bead round the belly.
    asset.add(place(transform(torus(2.755, .035, 64, 8), at=(0, 1.56, 0), rot=(pi / 2, 0, 0))), M['steel'])
    spout = spline([(0, 1.0, 2.35), (0, 1.5, 3.1), (0, 2.3, 3.6), (0, 3.0, 3.95), (0, 3.3, 4.25)], 6)
    asset.add(place(tube(spout, lambda t: .46 - .3 * t ** .65, 16)), M['steel'], soft=True)
    asset.add(place(transform(torus(.16, .03, 16, 6), at=(0, 3.3, 4.25), rot=(-.785, 0, 0))), M['steel'], soft=True)
    grip = spline([(0, 2.7, -2.0), (0, 3.05, -2.9), (0, 2.75, -3.6), (0, 1.9, -3.75), (0, 1.1, -3.4), (0, .95, -2.5)], 6)
    asset.add(place(transform(tube(grip, .17, 12), scale=(.7, 1, 1))), M['steel'], soft=True)
    asset.add(place(transform(capsule(.25, 1.0, 16), at=(0, 2.15, -3.74), rot=(-.12, 0, 0))), M['bakelite'], soft=True)
    if lid:
        dome = fillet([(0, 3.28), (1.6, 3.28), (1.62, 3.38), (1.3, 3.56), (.7, 3.72), (.2, 3.78), (.2, 3.88), (0, 3.88)], .05, 2)
        asset.add(place(lathe(dome, 48)), M['steel'])
        knob = fillet([(0, 3.86), (.16, 3.86), (.14, 3.98), (.34, 4.1), (.36, 4.22), (.2, 4.36), (0, 4.4)], .03, 2)
        asset.add(place(lathe(knob, 24)), M['bakelite'], soft=True)


def teapot():
    asset = Asset('Teapot')
    kettle(asset, 0, 1, False)
    kettle(asset, 3.25, .66, True)
    return asset.finish(angle=40)


def tea_tray():
    asset = Asset('TeaTray')
    profile = [(0, 0), (4.85, 0), (5.2, .08), (5.45, .38), (5.53, .5), (5.5, .58), (5.4, .56), (5.3, .44), (5.06, .21), (4.8, .16), (0, .16)]
    asset.add(lathe(profile[:-2], 96), M['brass'])
    asset.add(uv_planar(lathe(profile[-3:], 96), 11.2), M['chased'])
    for side in (-1, 1):
        loop = spline([(side * 5.25, .45, -1.0), (side * 5.75, .7, -.8), (side * 6.05, .8, 0), (side * 5.75, .7, .8), (side * 5.25, .45, 1.0)], 6)
        asset.add(transform(tube(loop, .1, 10), scale=(1, .8, 1)), M['brass'], soft=True)
    return asset.finish(angle=40, uv=True)


def name_plate():
    """A player's name plate: a walnut ridge block, like a desk sign, with a card in a brass frame on each sloping
    face (the player's name and cash are printed on the card in the game, PlateCard), and a brass cap along the
    top. Both faces read upright from their side: the card's texture coordinates run 0..1 left to right and
    bottom to top as each face is seen. Origin at the middle of its foot, on the table."""
    asset = Asset('NamePlate')
    L, base, foot, top, h = 2.2, .36, .05, .05, .64
    outline = [(-base, 0), (base, 0), (base, foot), (top, h), (-top, h), (-base, foot)]
    block = transform(prism(outline, L, .018, 2), at=(0, 0, -L / 2))
    asset.add(uv_box(transform(block, rot=(0, pi / 2, 0)), 1 / 2.4, 'x'), M['wood'])
    asset.add(box(L - .06, .028, .12, .008, 1), M['brass'], at=(0, h + .012, 0))
    # The faces: their middle and slope (the slope runs from the foot's top edge up to the ridge).
    a = math.atan2(base - top, h - foot)
    centre = ((h + foot) / 2, (base + top) / 2)
    cw, ch, rim = 1.94, .5, .05

    def card():
        bm = bmesh.new()
        verts = [bm.verts.new(co) for co in ((-cw / 2, -ch / 2, .012), (cw / 2, -ch / 2, .012), (cw / 2, ch / 2, .012), (-cw / 2, ch / 2, .012))]
        face = bm.faces.new(verts)
        layer = bm.loops.layers.uv.verify()
        for loop, uv in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[layer].uv = uv
        return bm

    def frame():
        bars = [transform(box(cw + 2 * rim, rim, .036, .008, 1), at=(0, side * (ch + rim) / 2, .018)) for side in (-1, 1)]
        bars += [transform(box(rim, ch + .02, .034, .008, 1), at=(side * (cw + rim) / 2, 0, .017)) for side in (-1, 1)]
        bars += [transform(sphere(.016, 10, 5, scale=(1, 1, .5)), at=(side * (cw / 2 + rim / 2), along * (ch / 2 + rim / 2), .036)) for side in (-1, 1) for along in (-1, 1)]
        return join(*bars)

    for side in (-1, 1):
        at = (0, centre[0] + .004 * cos(a), side * (centre[1] + .004 * sin(a)))
        rot = (-a, 0, 0) if side > 0 else (a, pi, 0)
        asset.add(transform(card(), at=at, rot=rot), M['plate'])
        asset.add(transform(frame(), at=at, rot=rot), M['brass'])
    return asset.finish(angle=40, weighted=True, uv=True)


decorated_materials()
board_frame()
bank_box()
tea_glass()
tea_saucer()
coffee_cup()
coffee_saucer()
teapot()
tea_tray()
name_plate()

failures = review()
if failures:
    print('QA FAILED:', ', '.join(failures))
if not option('--only'):
    export('tableset.glb')
