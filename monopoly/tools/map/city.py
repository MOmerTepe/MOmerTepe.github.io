"""The board's 3D city, laid out from the OSM data so that everything on the map stands where it really is.

- Buildings fill the real street blocks. The land between the streets, railways and water is cut into its
  blocks; each block gets a grid of building lots turned square to its streets, and a lot is built on only where
  real buildings stand under it, so streets, squares, parks and courtyards stay open as they are. What stands on
  a lot follows the buildings under it (their OSM height where it is known, their size), the land use (housing,
  offices and shops, industry, schools and hospitals) and the quarter: timber houses in Fener, Balat, Zeyrek,
  Kuzguncuk, Beylerbeyi and Arnavutköy, nineteenth-century stone blocks in Galata, Pera, Nişantaşı and Kadıköy,
  offices in Şişli and Altunizade, apartment blocks everywhere else.
- Towers stand on the real tall buildings (twelve floors and up in OSM), one per building, as tall as it is.
- Mosques and churches stand on the real places of worship. Mosques face Mecca, as the real ones do.
- Trees fill the real woods, parks and cemeteries (rows of cypresses there), off the buildings and paths.
- Bridges: the real bridges over the Golden Horn and the Bosphorus, from end to end.

Every building is a model from assets/models/city.glb (tools/build_city.py); TYPES below names them in the order
the data refers to them, and city.js reads the same list. Tier 0 is what the "balanced" city setting shows
(the lots along the streets, half the trees); tier 1 fills in for "full".
"""
import math

import numpy as np
from PIL import Image, ImageDraw

import geo
import transport
from geo import HALF, KM, area, centroid, to_board

R = 3072                      # raster size over the map square (about 4 m a pixel)
K = R / (2 * HALF)            # pixels per board unit
METRE = 1 / (KM * 1000)       # board units per metre
FLOOR = 3.1 * METRE * 1.6     # one floor in board units: a real storey, raised by 1.6 so the city reads
QIBLA = math.radians(151)     # the direction of Mecca from Istanbul, clockwise from north

# The building models, in the order the data uses (city.js has the same list). floors: the model's own storeys,
# so a tower's height can be set from its real one.
TYPES = [
    ('Apt_A', 5),        # 0  apartment block, flat roof with water tanks
    ('Apt_B', 7),        # 1  taller block with shops on the ground floor, solar heaters on the roof
    ('Apt_C', 4),        # 2  older block with a bay window and a tiled hip roof
    ('Apt_D', 6),        # 3  block with a tiled hip roof
    ('Stone_A', 5),      # 4  nineteenth-century stone block with a cornice
    ('Stone_B', 5),      # 5  stone block with a mansard roof
    ('House_Wood', 3),   # 6  Ottoman timber house with a jutting upper floor
    ('House_Small', 2),  # 7  small house with a gable roof
    ('Office_A', 10),    # 8  office block
    ('Tower_A', 24),     # 9  glass tower
    ('Tower_B', 36),     # 10 tall slender tower
    ('Block_Large', 4),  # 11 school, hospital or public building
    ('Shed', 1),         # 12 warehouse or workshop
]
TREES = ['Tree_Plane', 'Tree_Round', 'Tree_Pine', 'Tree_Cypress', 'Shrub']

# Quarters with their own kind of building: (lon, lat), radius in km.
ZONES = {
    'wood': [((28.9500, 41.0295), .55), ((28.9565, 41.0195), .28), ((29.0310, 41.0362), .42), ((29.0410, 41.0440), .38),
             ((29.0430, 41.0672), .38), ((28.9350, 41.0470), .4), ((29.0255, 41.0485), .2)],
    'stone': [((28.9770, 41.0300), .95), ((28.9950, 41.0490), .5), ((29.0262, 40.9865), .7), ((28.9720, 41.0145), .42)],
    'office': [((28.9840, 41.0570), .85), ((29.0440, 41.0215), .5), ((28.9880, 41.0450), .3)],
}
# The bridges over the water, by a point on each: kind, the model, and the real width in metres.
BRIDGES = [
    dict(name='Galata Bridge', model='Bridge_Galata', at=(28.9734, 41.0200), reach=.2, cls=('primary',), width=42),
    dict(name='Atatürk Bridge', model='Bridge_Ataturk', at=(28.9652, 41.0242), reach=.15, cls=('primary',), width=30),
    dict(name='Golden Horn Metro Bridge', model='Bridge_Metro', at=(28.9667, 41.0227), reach=.3, cls=('subway',), width=14),
    dict(name='Haliç Bridge', model='Bridge_Halic', at=(28.9416, 41.0431), reach=.35, cls=('trunk', 'motorway'), width=33),
    dict(name='15 July Martyrs Bridge', model='Bridge_July15', at=(29.0343, 41.0455), reach=.5, cls=('motorway',), width=33),
]


def px(pts):
    return [((x + HALF) * K, (z + HALF) * K) for x, z in pts]


def hash01(*values):
    """A number in [0, 1) that depends only on the values: the same city on every build."""
    h = 2166136261
    for v in values:
        h = ((h ^ (int(round(v * 100003)) & 0xffffffff)) * 16777619) & 0xffffffff
    h ^= h >> 15
    h = (h * 2246822519) & 0xffffffff
    h ^= h >> 13
    return h / 4294967296


def zone_of(x, z, zones):
    for name, spots in zones.items():
        for (cx, cz), r in spots:
            if (x - cx) ** 2 + (z - cz) ** 2 < r * r:
                return name
    return None


def board_zones():
    out = {}
    for name, spots in ZONES.items():
        out[name] = [(to_board(*ll), km / KM) for ll, km in spots]
    return out


# ---- Rasters. ----

class Rasters:
    """The map at about 4 m a pixel: land, streets, railways, buildings (with their index), green, land use."""

    ROAD_M = {'motorway': 28, 'trunk': 24, 'primary': 18, 'secondary': 14, 'tertiary': 12, 'link': 9, 'minor': 8,
              'service': 5, 'pedestrian': 7}

    def __init__(self, f, buildings):
        def canvas(mode='L', fill=0):
            im = Image.new(mode, (R, R), fill)
            return im, ImageDraw.Draw(im)

        im, d = canvas()
        for ring in f['land']:
            d.polygon(px(ring), fill=1)
        for ring in f['lakes']:
            d.polygon(px(ring), fill=0)
        for outer, holes in f.get('water_areas', []):
            d.polygon(px(outer), fill=0)
            for hole in holes:
                d.polygon(px(hole), fill=1)
        self.land = np.array(im, bool)

        im, d = canvas()
        self.roads = []
        for r in f['roads']:
            w = self.ROAD_M.get(r['cls'])
            if not w or r['tunnel']:
                continue
            # The streets drawn in 3D (transport.py) are drawn wider than they are: keep the houses off them.
            w *= transport.WIDE if r['cls'] in transport.ROAD_M else 1
            d.line(px(r['pts']), fill=1, width=max(2, int(round(w * METRE * K))))
            self.roads.append(r)
        for r in f['rails']:
            if r['tunnel'] or r['kind'] in ('subway', 'funicular'):
                continue
            d.line(px(r['pts']), fill=1, width=max(2, int(round(transport.width(r['kind']) * K))))
        self.street = np.array(im, bool)

        im, d = canvas('I', 0)
        for i, b in enumerate(buildings):
            d.polygon(px(b['outer']), fill=i + 1)
        self.building = np.array(im, np.int32)

        code = {'park': 1, 'wood': 2, 'cemetery': 3, 'scrub': 4, 'pitch': 5, 'sand': 6, 'rock': 6}
        im, d = canvas()
        for kind in ('park', 'scrub', 'wood', 'cemetery', 'pitch', 'sand', 'rock'):
            for outer, holes in f['green'].get(kind, []):
                d.polygon(px(outer), fill=code[kind])
                for hole in holes:
                    d.polygon(px(hole), fill=0)
        self.green = np.array(im, np.uint8)

        code = {'res': 1, 'com': 2, 'ind': 3, 'edu': 4, 'hosp': 5, 'mil': 6, 'plaza': 7}
        im, d = canvas()
        for kind in ('res', 'edu', 'hosp', 'com', 'ind', 'mil', 'plaza'):
            for outer, holes in f['landuse'].get(kind, []):
                d.polygon(px(outer), fill=code[kind])
                for hole in holes:
                    d.polygon(px(hole), fill=0)
        self.landuse = np.array(im, np.uint8)
        self.orientation = self._orientation()

    def _orientation(self, size=768, blur=5):
        """The way the streets run near every point, as an angle folded to a quarter turn."""
        s = size / R
        ci, di = Image.new('F', (size, size), 0), None
        si = Image.new('F', (size, size), 0)
        wi = Image.new('F', (size, size), 0)
        dc, ds, dw = ImageDraw.Draw(ci), ImageDraw.Draw(si), ImageDraw.Draw(wi)
        for r in self.roads:
            pts = [(x * s, y * s) for x, y in px(r['pts'])]
            for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
                if (x2 - x1) ** 2 + (y2 - y1) ** 2 < 1e-6:
                    continue
                a = 4 * math.atan2(y2 - y1, x2 - x1)
                dc.line([(x1, y1), (x2, y2)], fill=math.cos(a), width=2)
                ds.line([(x1, y1), (x2, y2)], fill=math.sin(a), width=2)
                dw.line([(x1, y1), (x2, y2)], fill=1.0, width=2)
        from build_map import box_blur
        c, sn = box_blur(np.array(ci), blur), box_blur(np.array(si), blur)
        c, sn = box_blur(c, blur), box_blur(sn, blur)
        return np.arctan2(sn, c) / 4

    def angle_at(self, x, z):
        size = self.orientation.shape[0]
        r = np.clip(((np.asarray(z) + HALF) / (2 * HALF) * size).astype(int), 0, size - 1)
        c = np.clip(((np.asarray(x) + HALF) / (2 * HALF) * size).astype(int), 0, size - 1)
        return self.orientation[r, c]


def sample(raster, x, z):
    r = np.clip(((np.asarray(z) + HALF) * K).astype(np.int64), 0, R - 1)
    c = np.clip(((np.asarray(x) + HALF) * K).astype(np.int64), 0, R - 1)
    return raster[r, c]


def components(free):
    """4-connected regions of a boolean raster: int32 labels 1..n (0 where not free)."""
    h, w = free.shape
    n = h * w
    big = np.int32(n)
    lab = np.where(free, np.arange(n, dtype=np.int32).reshape(h, w), big)
    while True:
        m = lab.copy()
        np.minimum(m[:, 1:], np.where(free[:, :-1], lab[:, :-1], big), out=m[:, 1:])
        np.minimum(m[:, :-1], np.where(free[:, 1:], lab[:, 1:], big), out=m[:, :-1])
        np.minimum(m[1:, :], np.where(free[:-1, :], lab[:-1, :], big), out=m[1:, :])
        np.minimum(m[:-1, :], np.where(free[1:, :], lab[1:, :], big), out=m[:-1, :])
        m[~free] = big
        flat = m.ravel()
        for _ in range(4):
            sel = flat < big
            flat[sel] = flat[flat[sel]]
        if np.array_equal(m, lab):
            break
        lab = m
    out = np.zeros(n, np.int32)
    sel = lab.ravel() < big
    _, inverse = np.unique(lab.ravel()[sel], return_inverse=True)
    out[sel] = inverse.astype(np.int32) + 1
    return out.reshape(h, w)


# ---- Buildings. ----

def dedupe(buildings):
    """Tiles repeat the buildings along their edges; keep one of each."""
    seen, out = set(), []
    for b in buildings:
        cx, cz = centroid(b['outer'])
        key = (round(cx, 4), round(cz, 4), round(abs(area(b['outer'])), 7))
        if key in seen:
            continue
        seen.add(key)
        out.append(b)
    return out


def footprint_frame(ring):
    """Centre, size along and across, and the angle of the longest side of a footprint (its oriented box)."""
    best, angle = 0, 0
    for (x1, z1), (x2, z2) in zip(ring, ring[1:]):
        length = math.hypot(x2 - x1, z2 - z1)
        if length > best:
            best, angle = length, math.atan2(z2 - z1, x2 - x1)
    ux, uz = math.cos(angle), math.sin(angle)
    us = [x * ux + z * uz for x, z in ring]
    vs = [-x * uz + z * ux for x, z in ring]
    u0, u1, v0, v1 = min(us), max(us), min(vs), max(vs)
    cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
    return cu * ux - cv * uz, cu * uz + cv * ux, u1 - u0, v1 - v0, angle


def building_layout(f, rasters, buildings, landmarks, bridges, log=print):
    """Lots on the real blocks, the towers, and the places of worship."""
    zones = board_zones()
    m2 = (KM * 1000) ** 2
    levels = [b['levels'] if b['levels'] >= 2 else 0 for b in buildings]
    areas = [abs(area(b['outer'])) * m2 for b in buildings]
    clear = [(l['x'], l['z'], l['r'] + .03) for l in landmarks]
    for b in bridges:
        (ax, az), (bx, bz) = b['a'], b['b']
        for t in np.linspace(0, 1, 12):
            clear.append((ax + (bx - ax) * t, az + (bz - az) * t, b['width'] / 2 + .025))

    def near_clear(x, z):
        return any((x - cx) ** 2 + (z - cz) ** 2 < r * r for cx, cz, r in clear)

    # Towers: one on each real tall building, as tall as it is.
    towers, taken = [], set()
    for i, b in enumerate(buildings):
        lv = levels[i]
        if lv < 12 or areas[i] < 250:
            continue
        cx, cz, along, across, angle = footprint_frame(b['outer'])
        if near_clear(cx, cz) or not sample(rasters.land, cx, cz):
            continue
        if any((cx - t[0]) ** 2 + (cz - t[1]) ** 2 < .018 ** 2 for t in towers):
            taken.add(i + 1)
            continue
        kind = 10 if lv >= 30 else 9 if lv >= 18 else 8
        side = min(.045, max(.018, math.sqrt(areas[i]) * METRE * 1.25))
        w, d = side, side * min(1, max(.62, across / max(along, 1e-6)))
        h = lv * FLOOR
        towers.append([cx, cz, w, d, -angle, h, kind, 0])
        taken.add(i + 1)

    # Places of worship: mosques turned toward Mecca, churches along their footprint.
    worship = []
    for i, b in enumerate(buildings):
        if b['kind'] != 'worship' or areas[i] < 110:
            continue
        cx, cz, along, across, angle = footprint_frame(b['outer'])
        if near_clear(cx, cz):
            taken.add(i + 1)
            continue
        size = min(.05, max(.02, math.sqrt(areas[i]) * METRE * 1.5))
        church = {'christian': 1, 'jewish': 2}.get(b.get('faith'), 0)
        # The model's portico (+z) faces away from the qibla wall.
        yaw = -angle if church else math.atan2(-math.sin(QIBLA), math.cos(QIBLA))
        minarets = 2 if areas[i] > 900 else 1
        worship.append([cx, cz, size, yaw, church, minarets if not church else 0])
        taken.add(i + 1)

    # Blocks: the land between the streets, railways and water.
    free = rasters.land & ~rasters.street
    labels = components(free)
    flat = labels.ravel()
    order = np.argsort(flat, kind='stable')
    counts = np.bincount(flat)
    starts = np.concatenate([[0], np.cumsum(counts)])
    log(f'  {len(counts) - 1} blocks')

    lots = []
    rows_all = order // R
    cols_all = order % R
    for block in range(1, len(counts)):
        n = counts[block]
        if n < 24:
            continue
        idx = slice(starts[block], starts[block + 1])
        rows, cols = rows_all[idx], cols_all[idx]
        xs = (cols + .5) / K - HALF
        zs = (rows + .5) / K - HALF
        bx, bz = xs.mean(), zs.mean()
        theta = float(np.median(rasters.angle_at(xs[::7], zs[::7])))
        zone = zone_of(bx, bz, zones)
        pitch = .021 if zone == 'wood' else .026 if zone == 'stone' else .027
        for (x, z, front, ids, p, second) in fill_block(block, labels, rasters, xs, zs, theta, pitch):
            if near_clear(x, z):
                continue
            ids = [i for i in ids if i not in taken]
            if not ids:
                continue
            main = max(set(ids), key=ids.count)
            if buildings[main - 1]['kind'] != 'plain':
                continue
            kind = building_type(x, z, levels[main - 1], areas[main - 1], int(sample(rasters.landuse, x, z)), zone)
            w = p * (.9 + .06 * hash01(x, z, 1))
            d = p * (.88 + .1 * hash01(x, z, 2))
            floors = TYPES[kind][1]
            if levels[main - 1] >= 3:
                floors = min(levels[main - 1], floors * 1.6)
            h = floors * FLOOR * (.88 + .24 * hash01(x, z, 4))
            yaw = math.atan2(front[0], front[1])
            lots.append([x, z, w, d, yaw, h, kind, 1 if second or front[2] else 0])
    log(f'  {len(lots)} building lots, {len(towers)} towers, {len(worship)} places of worship')
    return lots + towers, worship


def fill_block(block, labels, rasters, xs, zs, theta, pitch):
    """Lots on grids square to the block's streets, where buildings stand. A first grid of whole lots, then a
    finer one in the gaps it leaves. Each lot faces the nearest street; (x, z, (fx, fz, interior), ids, size, second)."""
    ux, uz = math.cos(theta), math.sin(theta)
    us = xs * ux + zs * uz
    vs = -xs * uz + zs * ux
    u0, u1, v0, v1 = us.min(), us.max(), vs.min(), vs.max()
    taken, out = [], []
    for second, p in enumerate((pitch, pitch * .66)):
        nu, nv = int((u1 - u0) / p), int((v1 - v0) / p)
        if nu < 1 or nv < 1:
            continue
        ou = u0 + (u1 - u0 - nu * p) / 2 + p / 2
        ov = v0 + (v1 - v0 - nv * p) / 2 + p / 2
        gu, gv = np.meshgrid(ou + np.arange(nu) * p, ov + np.arange(nv) * p, indexing='ij')
        to_xz = lambda u, v: (u * ux - v * uz, u * uz + v * ux)
        # The centre and four points toward the lot's sides must be in the block; three of nine on buildings.
        inside = sample(labels, *to_xz(gu, gv)) == block
        for a, b in ((.34, 0), (-.34, 0), (0, .34), (0, -.34)):
            inside &= sample(labels, *to_xz(gu + a * p, gv + b * p)) == block
        built = np.zeros(gu.shape, np.int32)
        ids = []
        for a in (-.38, 0, .38):
            for b in (-.38, 0, .38):
                bid = sample(rasters.building, *to_xz(gu + a * p, gv + b * p))
                built += bid > 0
                ids.append(bid)
        ok = inside & (built >= (3 if not second else 4))
        # Which way is the street: the first side whose edge leaves the block.
        sides = []
        for a, b in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sides.append(sample(labels, *to_xz(gu + a * p * .62, gv + b * p * .62)) != block)
        for i, j in zip(*np.nonzero(ok)):
            u, v = gu[i, j], gv[i, j]
            if second and any(abs(u - tu) < (tp + p) * .46 and abs(v - tv) < (tp + p) * .46 for tu, tv, tp in taken):
                continue
            taken.append((u, v, p))
            facing = [k for k in range(4) if sides[k][i, j]]
            interior = not facing
            k = facing[int(hash01(u, v, 5) * len(facing))] if facing else int(hash01(u, v, 6) * 4)
            a, b = ((0, 1), (0, -1), (1, 0), (-1, 0))[k]
            fx, fz = a * ux - b * uz, a * uz + b * ux
            x, z = to_xz(u, v)
            out.append((float(x), float(z), (fx, fz, interior), [int(q[i, j]) for q in ids if q[i, j]], p, bool(second)))
    return out


def building_type(x, z, lv, area_m2, landuse, zone):
    """Which model stands on a lot."""
    r = hash01(x, z, 7)
    if landuse == 3 or (area_m2 > 3500 and lv == 0 and landuse in (6, 7)):
        return 12
    if lv >= 8:
        return 8 if zone == 'office' or landuse == 2 else 1
    if landuse in (4, 5) and area_m2 > 900:
        return 11
    if landuse == 2 and area_m2 > 1200:
        return 8 if r < .45 else 11
    if zone == 'wood':
        if area_m2 < 260 or lv and lv <= 3:
            return 6 if r < .72 else 7
        return 2 if r < .6 else 3
    if zone == 'stone':
        return 4 if r < .45 else 5 if r < .75 else 1 if r < .9 else 3
    if zone == 'office':
        return 8 if r < .3 else 1 if r < .65 else 0
    if area_m2 < 90 and lv in (0, 1, 2):
        return 7 if r < .5 else 2
    return 0 if r < .34 else 1 if r < .56 else 2 if r < .78 else 3


# ---- Trees. ----

def value_noise(x, z, scale, seed):
    """Smooth noise in [0, 1): clearings in the parks, thicker and thinner woods."""
    gx, gz = x / scale, z / scale
    x0, z0 = np.floor(gx), np.floor(gz)
    tx, tz = gx - x0, gz - z0
    tx, tz = tx * tx * (3 - 2 * tx), tz * tz * (3 - 2 * tz)

    def corner(i, j):
        h = np.sin((x0 + i) * 127.1 + (z0 + j) * 311.7 + seed * 74.7) * 43758.5453
        return h - np.floor(h)
    a, b, c, d = corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz


def tree_layout(f, rasters, landmarks, log=print):
    out = []
    green, built, street, land = rasters.green, rasters.building > 0, rasters.street, rasters.land
    clear = [(l['x'], l['z'], l['r']) for l in landmarks]
    # (pitch, chance a spot holds a tree, noise threshold, species weights plane/round/pine/cypress/shrub)
    rules = {1: (.028, .88, .4, (3, 4, 2.5, 1, .5)), 2: (.022, .95, .16, (1.2, 3, 5, .6, .4)),
             4: (.04, .7, .3, (0, 1, 0, 0, 4))}
    for code, (pitch, chance, threshold, weights) in rules.items():
        n = int(2 * HALF / pitch)
        gx, gz = np.meshgrid(-HALF + (np.arange(n) + .5) * pitch, -HALF + (np.arange(n) + .5) * pitch, indexing='ij')
        jx = (np.sin(gx * 91.7 + gz * 47.3) * 43758.5453) % 1 - .5
        jz = (np.sin(gx * 23.1 + gz * 133.9) * 24634.6345) % 1 - .5
        x, z = gx + jx * pitch * .8, gz + jz * pitch * .8
        ok = (sample(green, x, z) == code) & ~sample(built, x, z) & ~sample(street, x, z) & sample(land, x, z)
        ok &= value_noise(x, z, .09, code) > threshold
        x, z = x[ok], z[ok]
        total = sum(weights)
        for xi, zi in zip(x.tolist(), z.tolist()):
            if hash01(xi, zi, 11) > chance or any((xi - cx) ** 2 + (zi - cz) ** 2 < r * r for cx, cz, r in clear):
                continue
            pick, acc = hash01(xi, zi, 12) * total, 0
            for species, wgt in enumerate(weights):
                acc += wgt
                if pick < acc:
                    break
            scale = .82 + .36 * hash01(xi, zi, 13)
            out.append([xi, zi, species, round(scale, 2), 0 if hash01(xi, zi, 14) < .5 else 1])
    # Cemeteries: cypresses in rows square to the paths around them.
    n_before = len(out)
    rows, step = .026, .02
    ys, xs_ = np.nonzero(green[::4, ::4] == 3)
    if len(xs_):
        cx = (xs_ * 4 + 2) / K - HALF
        cz = (ys * 4 + 2) / K - HALF
        theta = rasters.angle_at(cx, cz)
        # Snap each cell's grid to its own orientation; dedupe by the row/column it falls in.
        seen = set()
        for x0, z0, t in zip(cx.tolist(), cz.tolist(), theta.tolist()):
            ux, uz = math.cos(t), math.sin(t)
            u, v = x0 * ux + z0 * uz, -x0 * uz + z0 * ux
            iu, iv = round(u / step), round(v / rows)
            key = (iu, iv, round(t, 1))
            if key in seen:
                continue
            seen.add(key)
            u, v = iu * step, iv * rows
            x, z = u * ux - v * uz, u * uz + v * ux
            if sample(green, x, z) != 3 or sample(built, x, z) or sample(street, x, z) or hash01(x, z, 21) < .14:
                continue
            if any((x - a) ** 2 + (z - b) ** 2 < r * r for a, b, r in clear):
                continue
            out.append([x, z, 3, round(.85 + .3 * hash01(x, z, 22), 2), 0 if hash01(x, z, 23) < .6 else 1])
    log(f'  {len(out)} trees ({len(out) - n_before} cypresses in cemeteries)')
    return out


# ---- Bridges. ----

def bridge_layout(f, land, log=print):
    """Each bridge over the water from its OSM bridge ways (joined again where the tiles cut them), end to end."""
    out = []
    ways = [r for r in f['roads'] + f['rails'] if r.get('bridge') and len(r['pts']) >= 2]
    for spec in BRIDGES:
        bx, bz = to_board(*spec['at'])
        mine = [r for r in ways if (r.get('cls') or r.get('kind')) in spec['cls']]
        chosen = [r for r in mine if min(math.hypot(p[0] - bx, p[1] - bz) for p in r['pts']) < spec['reach']]
        if not chosen:
            log(f'  no bridge ways near {spec["name"]}')
            continue
        # Pieces that continue a chosen way, end to end.
        grown = True
        while grown:
            grown = False
            ends = [p for r in chosen for p in (r['pts'][0], r['pts'][-1])]
            for r in mine:
                if r in chosen or max(math.hypot(p[0] - bx, p[1] - bz) for p in r['pts']) > spec['reach'] * 1.7:
                    continue
                if any(math.hypot(e[0] - q[0], e[1] - q[1]) < .006 for q in (r['pts'][0], r['pts'][-1]) for e in ends):
                    chosen.append(r)
                    grown = True
        P = np.array([p for r in chosen for p in r['pts']])
        mx, mz = P.mean(axis=0)
        vals, vecs = np.linalg.eigh(np.cov((P - [mx, mz]).T))
        ux, uz = vecs[:, 1]
        proj = (P[:, 0] - mx) * ux + (P[:, 1] - mz) * uz
        lo, hi = proj.min(), proj.max()
        # From shore to shore, and a quarter of that again onto the land at each end, within the ways.
        t = np.linspace(lo, hi, 400)
        wet = ~sample(land, mx + ux * t, mz + uz * t)
        if wet.any():
            w0, w1 = t[np.argmax(wet)], t[len(t) - 1 - np.argmax(wet[::-1])]
            reach = max(.05, (w1 - w0) * .25)
            lo, hi = max(lo, w0 - reach), min(hi, w1 + reach)
        a = [float(mx + ux * lo), float(mz + uz * lo)]
        b = [float(mx + ux * hi), float(mz + uz * hi)]
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        out.append(dict(name=spec['name'], model=spec['model'], a=a, b=b, width=spec['width'] * METRE * 1.8))
        log(f'  {spec["name"]}: {length * KM * 1000:.0f} m')
    return out


def layout(f, landmarks, log=print):
    buildings = dedupe(f['buildings'])
    log(f'  {len(buildings)} buildings after removing tile duplicates')
    rasters = Rasters(f, buildings)
    bridges = bridge_layout(f, rasters.land, log)
    houses, worship = building_layout(f, rasters, buildings, landmarks, bridges, log)
    trees = tree_layout(f, rasters, landmarks, log)
    return dict(buildings=houses, worship=worship, trees=trees, bridges=bridges, rasters=rasters)
