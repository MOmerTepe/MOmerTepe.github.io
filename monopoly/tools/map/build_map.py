"""Build the middle of the Istanbul Exchange board, a map of the city, from OpenStreetMap data.

  python -P tools/map/build_map.py <osm-cache> [--ss 3] [--preview <folder>]

<osm-cache> is the folder tools/map/fetch_osm.mjs filled. The builder writes two files to assets/map/:
- istanbul.webp, the printed map of the board's inner square: land and land use, parks, woods and cemeteries,
  every building footprint, the street network, railways, the sea with its shallows and engraved waterlines,
  piers and ferry lanes. It has no lettering: the game letters it at run time (city.js), in the board's fonts.
- istanbul.js, the data the game needs: the shoreline (for the glossy water), where the 3D houses, trees and
  landmarks stand, the ferry lines, the Bosphorus bridge, the board's properties, and the labels.
--ss is the supersampling factor (3 by default); --preview also writes a small copy and full-size crops there.

Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).
"""
import json
import math
import os
import random
import sys
import time

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo  # noqa: E402
from geo import HALF, KM, centroid, inside, polygons, simplify, to_board  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'map')
OUT = 3072                      # the printed map's size in pixels (the board's 4096 canvas gives the map 3021)
M_PER_UNIT = KM * 1000          # metres in one board unit
FINAL_M = 2 * HALF * M_PER_UNIT / OUT   # metres per pixel of the finished map (about 4 m)


def hexc(value):
    value = value.lstrip('#')
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


# ---- The look: a warm printed map on the board's paper. ----
INK = hexc('#24211c')
LAND = hexc('#ebe0c3')
TINT = {
    'res': hexc('#e6d9b9'), 'com': hexc('#ead3b3'), 'ind': hexc('#ddd6c6'), 'mil': hexc('#e2d8bf'),
    'edu': hexc('#ecdcaf'), 'hosp': hexc('#ecd8bf'), 'rel': hexc('#e8d6b4'), 'plaza': hexc('#f1e8d3'),
}
GREEN = {
    'park': hexc('#c9d6a3'), 'wood': hexc('#b1c48d'), 'scrub': hexc('#c3cf9d'), 'cemetery': hexc('#c2cda4'),
    'pitch': hexc('#b9cf90'), 'sand': hexc('#efe0b2'), 'rock': hexc('#ddd5c4'),
}
WATER_SHALLOW, WATER_DEEP = hexc('#8fcdd0'), hexc('#2d7ea4')
WATERLINE = hexc('#1d5f80')
COAST = hexc('#3b6e86')
BUILDING = [hexc('#d9c4a0'), hexc('#d5bf9a'), hexc('#dcc8a6'), hexc('#d2bb98')]
BUILDING_EDGE = hexc('#a48a66')
BUILDING_SHADOW = hexc('#6b5a42')
WORSHIP, WORSHIP_EDGE = hexc('#b9563e'), hexc('#7a3122')
MONUMENT, MONUMENT_EDGE = hexc('#c98f68'), hexc('#8a5a3c')
PIER, PIER_EDGE = hexc('#e2d6bb'), hexc('#7d6c55')
# Streets: (fill, casing, fill width, casing width) in pixels of the finished map.
ROAD = {
    'motorway': ('#e7a465', '#94552f', 3.6, 5.4), 'trunk': ('#ecb777', '#9a663b', 3.3, 5.0),
    'primary': ('#f3d68b', '#9f824d', 3.0, 4.5), 'secondary': ('#fbf1d2', '#a6926c', 2.5, 3.8),
    'tertiary': ('#fdf8ea', '#ae9c79', 2.1, 3.3), 'link': ('#fbf1d2', '#a6926c', 1.6, 2.6),
    'minor': ('#fbf7ec', '#c3b190', 1.3, 2.1), 'pedestrian': ('#f2e9d5', '#c8b795', 1.4, 2.2),
    'service': ('#f8f2e4', None, .8, 0),
}
ROAD_ORDER = ['service', 'minor', 'pedestrian', 'link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway']
BRIDGE_CASING = hexc('#3e3933')
RAIL = hexc('#57504a')
FERRY = (247, 243, 230)


# ---- Reading the OSM layers. ----

def tags(e):
    return e.get('tags', {})


def classify_green(t):
    lu, le, na, am = t.get('landuse'), t.get('leisure'), t.get('natural'), t.get('amenity')
    if lu == 'cemetery' or am == 'grave_yard':
        return 'cemetery'
    if lu == 'forest' or na == 'wood':
        return 'wood'
    if na in ('scrub', 'heath'):
        return 'scrub'
    if le in ('pitch', 'track', 'stadium'):
        return 'pitch'
    if na in ('beach', 'sand'):
        return 'sand'
    if na == 'bare_rock':
        return 'rock'
    if le or lu in ('grass', 'meadow', 'recreation_ground', 'village_green', 'allotments', 'orchard', 'flowerbed') or na == 'grassland':
        return 'park'
    return None


def in_frame(points, margin=.3):
    xs = [p[0] for p in points]
    zs = [p[1] for p in points]
    m = HALF + margin
    return max(xs) > -m and min(xs) < m and max(zs) > -m and min(zs) < m


# Land use classes of the OpenMapTiles landuse layer.
TILE_LANDUSE = {'residential': 'res', 'suburb': 'res', 'quarter': 'res', 'neighbourhood': 'res', 'commercial': 'com', 'retail': 'com',
                'industrial': 'ind', 'railway': 'ind', 'garages': 'ind', 'quarry': 'ind', 'dam': 'ind', 'military': 'mil',
                'school': 'edu', 'university': 'edu', 'college': 'edu', 'kindergarten': 'edu', 'library': 'edu', 'hospital': 'hosp', 'bus_station': 'plaza'}
TILE_ROAD = {'motorway': 'motorway', 'trunk': 'trunk', 'primary': 'primary', 'secondary': 'secondary', 'tertiary': 'tertiary',
             'minor': 'minor', 'raceway': 'minor', 'busway': 'minor', 'service': 'service'}
RAIL_KINDS = ('rail', 'narrow_gauge', 'light_rail', 'subway', 'tram', 'funicular', 'monorail')


def _clip_to_tile(parts, z, x, y):
    """Clip lines (lon/lat) to their tile's own square, dropping the buffer the tile shares with its neighbours, so
    that pieces of one line from neighbouring tiles meet end to end."""
    n = 2 ** z
    w, e = x / n * 360 - 180, (x + 1) / n * 360 - 180
    lat = lambda t: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * t / n))))
    north, south = lat(y), lat(y + 1)
    cx, cz = (w + e) / 2, (north + south) / 2
    sx, sz = (e - w) / 2, (north - south) / 2
    out = []
    for part in parts:
        local = [((lon - cx) / sx, (cz - la) / sz) for lon, la in part]
        for piece in geo._clip_chain(local, 1.0):
            out.append([(cx + u * sx, cz - v * sz) for u, v in piece])
    return out


def read_tiles(cache, f):
    """Buildings, streets, railways, ferry lanes, land use, piers and place names from the zoom-14 vector tiles."""
    import mvt
    folder = os.path.join(cache, 'tiles')
    buildings, roads, rails, ferries, piers, places, peaks = [], [], [], [], [], [], []
    landuse = {}
    board = lambda ring: [to_board(lon, lat) for lon, lat in ring]
    for name in sorted(os.listdir(folder)):
        if not name.endswith('.pbf'):
            continue
        z, x, y = map(int, name[:-4].split('-'))
        with open(os.path.join(folder, name), 'rb') as fh:
            tile = mvt.read_tile(fh.read(), z, x, y, layers={'building', 'transportation', 'landuse', 'place', 'mountain_peak'})
        for feat in tile.get('building', []):
            height = feat['props'].get('render_height') or 0
            for outer, holes in mvt.polygons(feat['parts']):
                pts = board(outer)
                if in_frame(pts, .05):
                    buildings.append({'outer': pts, 'holes': [board(h) for h in holes], 'kind': 'plain', 'levels': height / 3.2 if height else 0, 'name': ''})
        for feat in tile.get('landuse', []):
            kind = TILE_LANDUSE.get(feat['props'].get('class'))
            if kind:
                landuse.setdefault(kind, []).extend((board(o), [board(h) for h in hs]) for o, hs in mvt.polygons(feat['parts']))
        for feat in tile.get('transportation', []):
            p = feat['props']
            cls, sub = p.get('class'), p.get('subclass')
            if feat['type'] == 3:
                if cls == 'pier':
                    piers += [(True, board(o)) for o, hs in mvt.polygons(feat['parts'])]
                elif cls == 'path' and sub == 'pedestrian':
                    landuse.setdefault('plaza', []).extend((board(o), [board(h) for h in hs]) for o, hs in mvt.polygons(feat['parts']))
                continue
            if feat['type'] != 2:
                continue
            parts = [board(part) for part in _clip_to_tile(feat['parts'], z, x, y)]
            parts = [q for q in parts if len(q) > 1 and in_frame(q)]
            if not parts:
                continue
            brunnel = p.get('brunnel')
            layer = int(p.get('layer') or 0)
            if cls == 'ferry':
                ferries += [{'pts': q, 'name': '', 'id': 0} for q in parts]
            elif cls == 'pier':
                piers += [(False, q) for q in parts]
            elif cls in ('rail', 'transit'):
                kind = sub if sub in RAIL_KINDS else 'rail'
                if kind == 'rail' and p.get('service') in ('yard', 'siding', 'spur', 'crossover'):
                    kind = 'siding'
                rails += [{'kind': kind, 'pts': q, 'tunnel': brunnel == 'tunnel', 'bridge': brunnel == 'bridge', 'layer': layer, 'name': ''} for q in parts]
            elif cls in ('path', 'track'):
                if sub == 'pedestrian':
                    road = 'pedestrian'
                elif brunnel == 'tunnel':
                    continue
                else:
                    road = 'path'
                roads += [{'cls': road, 'pts': q, 'bridge': brunnel == 'bridge' and road != 'path', 'tunnel': False, 'layer': layer, 'name': ''} for q in parts]
            elif cls in TILE_ROAD:
                if cls == 'service' and p.get('service') in ('parking_aisle', 'driveway', 'drive-through'):
                    continue
                road = 'link' if p.get('ramp') and cls in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary') else TILE_ROAD[cls]
                roads += [{'cls': road, 'pts': q, 'bridge': brunnel == 'bridge', 'tunnel': brunnel == 'tunnel', 'layer': layer, 'oneway': bool(p.get('oneway')), 'name': ''} for q in parts]
        for feat in tile.get('place', []):
            p = feat['props']
            if feat['parts'] and p.get('name'):
                places.append({'class': p.get('class'), 'name': p.get('name'), 'name_en': p.get('name_en') or p.get('name'), 'rank': p.get('rank', 99), 'at': to_board(*feat['parts'][0][0])})
        for feat in tile.get('mountain_peak', []):
            p = feat['props']
            if feat['parts'] and p.get('name'):
                peaks.append({'name': p.get('name'), 'ele': p.get('ele'), 'at': to_board(*feat['parts'][0][0])})
    # Places repeat in every tile that buffers them; keep one of each.
    seen, unique = set(), []
    for place in places:
        key = (place['name'], round(place['at'][0], 2), round(place['at'][1], 2))
        if key not in seen:
            seen.add(key)
            unique.append(place)
    f.update(buildings=buildings, roads=roads, rails=rails, ferries=ferries, piers=piers, landuse=landuse, places=unique, peaks=peaks)


def mark_landmark_buildings(f):
    """Mosques, churches and palaces print in their own colours: find the footprint under each one's OSM centre."""
    marks = []
    for e in f['pois']:
        t = tags(e)
        c = e.get('center') or ({'lat': e['lat'], 'lon': e['lon']} if 'lat' in e else None)
        if not c:
            continue
        b = t.get('building', '')
        if b in ('mosque', 'church', 'cathedral', 'chapel', 'synagogue') or (t.get('amenity') == 'place_of_worship' and e['type'] != 'node'):
            faith = 'christian' if t.get('religion') == 'christian' or b in ('church', 'cathedral', 'chapel') else \
                'jewish' if t.get('religion') == 'jewish' or b == 'synagogue' else 'muslim'
            marks.append(('worship', to_board(c['lon'], c['lat']), faith))
        elif b == 'palace' or (t.get('tourism') == 'museum' and e['type'] != 'node' and b) or t.get('historic') in ('palace', 'castle'):
            marks.append(('monument', to_board(c['lon'], c['lat']), None))
    cell = .05
    grid = {}
    for i, b in enumerate(f['buildings']):
        xs = [p[0] for p in b['outer']]
        zs = [p[1] for p in b['outer']]
        b['box'] = (min(xs), min(zs), max(xs), max(zs))
        for gx in range(int(math.floor(min(xs) / cell)), int(math.floor(max(xs) / cell)) + 1):
            for gz in range(int(math.floor(min(zs) / cell)), int(math.floor(max(zs) / cell)) + 1):
                grid.setdefault((gx, gz), []).append(i)
    found = 0
    for kind, (x, z), faith in marks:
        for i in grid.get((int(math.floor(x / cell)), int(math.floor(z / cell))), []):
            b = f['buildings'][i]
            x0, z0, x1, z1 = b['box']
            if x0 <= x <= x1 and z0 <= z <= z1 and inside(b['outer'], x, z):
                if b['kind'] == 'plain' or kind == 'worship':
                    b['kind'] = kind
                    if faith:
                        b['faith'] = faith
                found += 1
                break
    print(f'  {found} of {len(marks)} landmark centres fall on a footprint')


def read(cache):
    t0 = time.time()
    f = {}
    f['land'], f['lakes'] = geo.coast_land(geo.load(cache, 'coast'), HALF + .06)
    water_areas, water_lines = [], []
    for e in geo.load_many(cache, 'water'):
        t = tags(e)
        if t.get('waterway') in ('river', 'stream', 'canal') and e['type'] == 'way':
            if t.get('tunnel') in ('yes', 'culvert'):
                continue
            pts = geo.line(e.get('geometry', []))
            if len(pts) > 1 and in_frame(pts):
                water_lines.append((t['waterway'], pts))
        else:
            water_areas += [p for p in polygons(e) if in_frame(p[0])]
    f['water_areas'], f['water_lines'] = water_areas, water_lines
    green = {}
    for e in geo.load_many(cache, 'green'):
        kind = classify_green(tags(e))
        if kind:
            green.setdefault(kind, []).extend(p for p in polygons(e) if in_frame(p[0]))
    f['green'] = green
    f['pois'] = geo.load(cache, 'pois')
    read_tiles(cache, f)
    mark_landmark_buildings(f)
    buildings, roads, rails, ferries = f['buildings'], f['roads'], f['rails'], f['ferries']
    print(f'read: {len(f["land"])} land rings, {len(buildings)} buildings, {len(roads)} streets, {len(rails)} railways, '
          f'{len(ferries)} ferry lines, {sum(map(len, green.values()))} green areas in {time.time() - t0:.0f} s')
    return f


# ---- Drawing. ----

class Canvas:
    def __init__(self, ss):
        self.ss = ss
        self.px = OUT * ss
        self.k = self.px / (2 * HALF)
        self.image = Image.new('RGB', (self.px, self.px), LAND)

    def p(self, pts):
        k, h = self.k, HALF
        return [((x + h) * k, (z + h) * k) for x, z in pts]

    def w(self, final_px):
        """A width given in finished-map pixels, in canvas pixels."""
        return max(1, int(round(final_px * self.ss)))

    def mask(self):
        return Image.new('L', (self.px, self.px), 0)

    def fill_polys(self, mask, polys, value=255):
        d = ImageDraw.Draw(mask)
        for outer, holes in polys:
            pts = self.p(outer)
            if len(pts) < 3:
                continue
            if not holes:
                d.polygon(pts, fill=value)
                continue
            xs, zs = zip(*pts)
            x0, z0 = max(0, int(min(xs)) - 1), max(0, int(min(zs)) - 1)
            x1, z1 = min(self.px, int(max(xs)) + 2), min(self.px, int(max(zs)) + 2)
            if x1 <= x0 or z1 <= z0:
                continue
            tmp = Image.new('L', (x1 - x0, z1 - z0), 0)
            td = ImageDraw.Draw(tmp)
            td.polygon([(x - x0, z - z0) for x, z in pts], fill=255)
            for hole in holes:
                td.polygon([(x - x0, z - z0) for x, z in self.p(hole)], fill=0)
            mask.paste(value, (x0, z0), tmp)
        return mask

    def paint(self, color, mask, alpha=1.0):
        if alpha < 1:
            mask = mask.point(lambda v: int(v * alpha + .5))
        self.image.paste(color, (0, 0), mask)

    def lines(self, mask, polylines, width, value=255, round_caps=True):
        d = ImageDraw.Draw(mask)
        r = width / 2
        for pts in polylines:
            q = self.p(pts)
            d.line(q, fill=value, width=width, joint='curve')
            if round_caps and width > 2:
                for x, z in (q[0], q[-1]):
                    d.ellipse([x - r, z - r, x + r, z + r], fill=value)
        return mask


def dashes(pts, on, off, phase=0.0):
    """Split a polyline into dashes; on and off in board units."""
    out, cur, pos, drawing = [], [], -phase, True
    period = on + off
    left = on
    for i in range(len(pts) - 1):
        (ax, az), (bx, bz) = pts[i], pts[i + 1]
        seg = math.hypot(bx - ax, bz - az)
        t = 0.0
        while seg - t > 1e-12:
            step = min(left, seg - t)
            t2 = t + step
            if drawing:
                if not cur:
                    cur.append((ax + (bx - ax) * t / seg, az + (bz - az) * t / seg))
                cur.append((ax + (bx - ax) * t2 / seg, az + (bz - az) * t2 / seg))
            t = t2
            left -= step
            if left <= 1e-12:
                if drawing and len(cur) > 1:
                    out.append(cur)
                cur = []
                drawing = not drawing
                left = on if drawing else off
    if drawing and len(cur) > 1:
        out.append(cur)
    del period
    return out


def box_blur(a, r):
    """Box blur of a 2D float array, radius r (in pixels), with clamped edges."""
    if r < 1:
        return a
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
        if axis == 0:
            a = ((c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)).astype(np.float32)
        else:
            a = ((c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1)).astype(np.float32)
    return a


def _shift(a, dy, dx, fill):
    out = np.full_like(a, fill)
    h, w = a.shape
    ys, yd = (slice(dy, h), slice(0, h - dy)) if dy >= 0 else (slice(0, h + dy), slice(-dy, h))
    xs, xd = (slice(dx, w), slice(0, w - dx)) if dx >= 0 else (slice(0, w + dx), slice(-dx, w))
    out[yd, xd] = a[ys, xs]
    return out


def distance_from(mask, reach):
    """Euclidean distance (pixels) from the True cells, exact out to about reach, by jump flooding. float32."""
    h, w = mask.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.int32)
    sy = np.where(mask, yy, -1).astype(np.int32)
    sx = np.where(mask, xx, -1).astype(np.int32)
    far = np.int64(1) << 40
    best = np.where(mask, 0, far).astype(np.int64)
    step = 1 << max(0, int(math.ceil(math.log2(max(2, reach)))))
    steps = []
    while step >= 1:
        steps.append(step)
        step //= 2
    for step in steps + [1]:
        for dy in (-step, 0, step):
            for dx in (-step, 0, step):
                if not dy and not dx:
                    continue
                cy, cx = _shift(sy, dy, dx, -1), _shift(sx, dy, dx, -1)
                d = np.where(cy >= 0, (yy - cy).astype(np.int64) ** 2 + (xx - cx).astype(np.int64) ** 2, far)
                better = d < best
                sy[better], sx[better], best[better] = cy[better], cx[better], d[better]
    return np.sqrt(np.minimum(best, reach * reach * 4)).astype(np.float32)


def stipple(canvas, region, spacing, draw, seed):
    """Call draw(d, x, y, rng) at jittered grid points (finished-map spacing) inside a boolean region mask."""
    rng = random.Random(seed)
    s = spacing * canvas.ss
    h, w = region.shape
    d = ImageDraw.Draw(canvas.image)
    ys = np.arange(s / 2, h, s)
    xs = np.arange(s / 2, w, s)
    for row, y in enumerate(ys):
        for x in xs:
            jx = x + (rng.random() - .5) * s * .9 + (s / 2 if row % 2 else 0)
            jy = y + (rng.random() - .5) * s * .9
            ix, iy = int(jx), int(jy)
            if 0 <= ix < w and 0 <= iy < h and region[iy, ix]:
                draw(d, jx, jy, rng)


def render(f, ss, log=print):
    t0 = time.time()
    cv = Canvas(ss)
    px = cv.px

    # Land: the paper, mottled a little like a print.
    rng = np.random.default_rng(1453)
    noise = rng.random((48, 48)).astype(np.float32)
    noise = np.array(Image.fromarray((noise * 255).astype(np.uint8)).resize((px, px), Image.BICUBIC), dtype=np.float32) / 255 - .5
    base = np.array(cv.image, dtype=np.float32)
    base += noise[..., None] * np.array([7, 6, 4], np.float32)
    cv.image = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    del base, noise

    # Land use, then parks, woods and cemeteries.
    for kind in ('res', 'com', 'ind', 'mil', 'edu', 'hosp', 'rel'):
        polys = f['landuse'].get(kind, [])
        if polys:
            cv.paint(TINT[kind], cv.fill_polys(cv.mask(), polys), .9 if kind != 'res' else .75)
    mil = f['landuse'].get('mil', [])
    if mil:
        hatch = cv.mask()
        d = ImageDraw.Draw(hatch)
        step = 7 * ss
        for c in range(-px, px, step):
            d.line([(c, 0), (c + px, px)], fill=255, width=max(1, ss))
        cv.paint(hexc('#b9a68a'), ImageChops.multiply(hatch, cv.fill_polys(cv.mask(), mil)), .45)
    green_masks = {}
    for kind in ('park', 'scrub', 'wood', 'cemetery', 'pitch', 'sand', 'rock'):
        polys = f['green'].get(kind, [])
        if not polys:
            continue
        m = cv.fill_polys(cv.mask(), polys)
        green_masks[kind] = m
        cv.paint(GREEN[kind], m)
        if kind in ('park', 'wood', 'cemetery', 'pitch'):
            edge = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3 if ss < 3 else 5)))
            cv.paint({'park': hexc('#98ab72'), 'wood': hexc('#7f9862'), 'cemetery': hexc('#8e9c74'), 'pitch': hexc('#f4f1e4')}[kind], edge, .55)
    log(f'  land use {time.time() - t0:.0f} s')

    # Woods: overlapping crowns. Parks: scattered trees. Cemeteries: rows of cypresses.
    def crown(d, x, y, rng, r=2.0, tone=(126, 152, 94)):
        rr = r * ss * (.8 + rng.random() * .45)
        d.ellipse([x - rr + ss * .6, y - rr + ss * .8, x + rr + ss * .6, y + rr + ss * .8], fill=(118, 132, 88))
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=tuple(int(c * (.94 + rng.random() * .12)) for c in tone))
        hr = rr * .45
        d.ellipse([x - rr * .45 - hr * .3, y - rr * .45 - hr * .3, x - rr * .45 + hr, y - rr * .45 + hr], fill=(176, 196, 140))

    def cypress(d, x, y, rng):
        hw, hh = .85 * ss, (2.2 + rng.random() * .8) * ss
        d.ellipse([x - hw + ss * .7, y - hh + ss * 1.2, x + hw + ss * .7, y + hh + ss * 1.2], fill=(120, 128, 96))
        d.ellipse([x - hw, y - hh, x + hw, y + hh], fill=(78, 104, 70))

    if 'wood' in green_masks:
        region = np.array(green_masks['wood'].filter(ImageFilter.MinFilter(5))) > 128
        stipple(cv, region, 4.2, lambda d, x, y, r: crown(d, x, y, r, 2.3, (124, 152, 92)), 11)
    if 'park' in green_masks:
        region = np.array(green_masks['park'].filter(ImageFilter.MinFilter(7))) > 128
        stipple(cv, region, 8.5, lambda d, x, y, r: crown(d, x, y, r, 1.8, (140, 166, 104)) if r.random() < .7 else None, 12)
    if 'cemetery' in green_masks:
        region = np.array(green_masks['cemetery'].filter(ImageFilter.MinFilter(5))) > 128
        stipple(cv, region, 4.6, lambda d, x, y, r: cypress(d, x, y, r) if r.random() < .62 else None, 13)
    log(f'  trees {time.time() - t0:.0f} s')

    # The sea: from the coastline, with inland water on top.
    land = cv.fill_polys(cv.mask(), [(r, []) for r in f['land']])
    if f['lakes']:
        cv.fill_polys(land, [(r, []) for r in f['lakes']], 0)
    sea = ImageChops.invert(land)
    inland = cv.fill_polys(cv.mask(), f['water_areas'])
    for kind, pts in f['water_lines']:
        cv.lines(inland, [pts], cv.w({'river': 4.5, 'canal': 3.5}.get(kind, 1.6)))
    water = ImageChops.lighter(sea, inland)
    # How far each bit of water is from the shore, in metres, worked out on a coarse grid and smoothed.
    coarse = OUT // 2
    land_lo = np.array(ImageChops.invert(water).resize((coarse, coarse), Image.BOX)) > 127
    m_lo = 2 * HALF * M_PER_UNIT / coarse
    dist = box_blur(distance_from(land_lo, int(560 / m_lo) + 2), 1) * m_lo
    dist_hi = np.array(Image.fromarray(dist).resize((px, px), Image.BICUBIC), dtype=np.float32)
    del dist
    t = np.clip(dist_hi / 340, 0, 1)
    t = t * t * (3 - 2 * t)
    col = np.array(WATER_SHALLOW, np.float32) * (1 - t[..., None]) + np.array(WATER_DEEP, np.float32) * t[..., None]
    del t
    # Engraved waterlines following the shore, fading out to sea.
    wl = np.zeros_like(dist_hi)
    half_w = .55 * FINAL_M + FINAL_M / ss
    for r, a in ((16, .55), (40, .46), (74, .38), (120, .3), (180, .23), (255, .16), (350, .1)):
        wl = np.maximum(wl, np.clip(1 - np.abs(dist_hi - r) / half_w, 0, 1) * a)
    col = col * (1 - wl[..., None]) + np.array(WATERLINE, np.float32) * wl[..., None]
    # A pale margin along the shore.
    foam = np.clip(1 - dist_hi / 9, 0, 1) * .35
    col = col * (1 - foam[..., None]) + np.array([236, 240, 226], np.float32) * foam[..., None]
    del wl, foam, dist_hi
    sea_rgb = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))
    del col
    cv.image.paste(sea_rgb, (0, 0), water)
    del sea_rgb
    log(f'  water {time.time() - t0:.0f} s')

    # Ferry lines, dashed across the water: the ones the 3D ferries sail (layout.py).
    lane = cv.mask()
    for line in f['lines']:
        cv.lines(lane, dashes(line['points'], .03, .022), cv.w(1.4), round_caps=False)
    cv.paint(FERRY, ImageChops.multiply(lane, water), .78)

    # Piers, quays and breakwaters.
    pier_area, pier_line = cv.mask(), cv.mask()
    cv.fill_polys(pier_area, [(pts, []) for closed, pts in f['piers'] if closed])
    cv.lines(pier_line, [pts for closed, pts in f['piers'] if not closed], cv.w(3.0))
    piers = ImageChops.lighter(pier_area, pier_line)
    cv.paint(PIER_EDGE, piers.filter(ImageFilter.MaxFilter(3)))
    cv.paint(PIER, piers)
    # The shoreline itself.
    edge = ImageChops.subtract(land, land.filter(ImageFilter.MinFilter(cv.w(1.1) * 2 + 1)))
    cv.paint(COAST, edge, .7)
    log(f'  shore {time.time() - t0:.0f} s')

    # Buildings: shadows to the south-east, longer for taller buildings, then the footprints.
    shadow = cv.mask()
    groups = {}
    for b in f['buildings']:
        lv = b['levels'] or 4
        band = 0 if lv <= 3 else 1 if lv <= 7 else 2 if lv <= 14 else 3
        groups.setdefault(band, []).append(b)
    for band, items in groups.items():
        off = (1.1, 1.8, 3.0, 5.0)[band] * ss
        layer = cv.fill_polys(cv.mask(), [(b['outer'], b['holes']) for b in items])
        shadow = ImageChops.lighter(shadow, ImageChops.offset(layer, int(off), int(off)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(ss * .9))
    cv.paint(BUILDING_SHADOW, shadow, .32)
    every = cv.fill_polys(cv.mask(), [(b['outer'], b['holes']) for b in f['buildings']])
    cv.paint(BUILDING_EDGE, every)
    inner = every.filter(ImageFilter.MinFilter(3))
    # Footprints in a few close tones, so the city reads as many buildings rather than one mass.
    rng_b = random.Random(7)
    tones = [cv.mask() for _ in BUILDING]
    special = {'worship': cv.mask(), 'monument': cv.mask()}
    for b in f['buildings']:
        target = special.get(b['kind']) or tones[rng_b.randrange(len(tones))]
        cv.fill_polys(target, [(b['outer'], b['holes'])])
    for tone, m in zip(BUILDING, tones):
        cv.paint(tone, ImageChops.multiply(m, inner))
    for kind, (fill, rim) in (('worship', (WORSHIP, WORSHIP_EDGE)), ('monument', (MONUMENT, MONUMENT_EDGE))):
        m = special[kind]
        cv.paint(rim, m)
        cv.paint(fill, ImageChops.multiply(m, inner))
    del tones, special, every, inner, shadow
    log(f'  buildings {time.time() - t0:.0f} s')

    # Streets: paths, then tunnels (dashed), casings and fills by importance, then bridges by layer.
    paths = cv.lines(cv.mask(), [seg for r in f['roads'] if r['cls'] == 'path' for seg in dashes(r['pts'], .006, .004)], cv.w(.7), round_caps=False)
    cv.paint(hexc('#a08c6c'), paths, .45)
    ground = [r for r in f['roads'] if r['cls'] != 'path' and not r['bridge'] and not r['tunnel']]
    tunnels = [r for r in f['roads'] if r['cls'] != 'path' and r['tunnel'] and not r['bridge']]
    for cls in ROAD_ORDER:
        fill, casing, fw, cw = ROAD[cls]
        items = [seg for r in tunnels if r['cls'] == cls for seg in dashes(r['pts'], .012, .008)]
        if casing and items and cls not in ('service', 'minor', 'pedestrian'):
            cv.paint(hexc(casing), cv.lines(cv.mask(), items, cv.w(cw * .8), round_caps=False), .45)
    for cls in ROAD_ORDER:
        fill, casing, fw, cw = ROAD[cls]
        items = [r['pts'] for r in ground if r['cls'] == cls]
        if casing and items:
            cv.paint(hexc(casing), cv.lines(cv.mask(), items, cv.w(cw)))
    for cls in ROAD_ORDER:
        fill, casing, fw, cw = ROAD[cls]
        items = [r['pts'] for r in ground if r['cls'] == cls]
        if items:
            cv.paint(hexc(fill), cv.lines(cv.mask(), items, cv.w(fw)))
    log(f'  streets {time.time() - t0:.0f} s')

    # Railways: a dark line with white dashes; trams as a fine dark line; tunnels dashed and faint.
    for kind, alpha in (('subway', .4), ('rail', .6)):
        items = [seg for r in f['rails'] if r['tunnel'] and r['kind'] == kind for seg in dashes(r['pts'], .012, .012)]
        if items:
            cv.paint(RAIL, cv.lines(cv.mask(), items, cv.w(.9), round_caps=False), alpha)
    rail_main = [r['pts'] for r in f['rails'] if not r['tunnel'] and r['kind'] in ('rail', 'narrow_gauge')]
    sidings = [r['pts'] for r in f['rails'] if not r['tunnel'] and r['kind'] == 'siding']
    trams = [r['pts'] for r in f['rails'] if not r['tunnel'] and r['kind'] in ('tram', 'light_rail', 'funicular', 'monorail', 'subway')]
    cv.paint(RAIL, cv.lines(cv.mask(), sidings, cv.w(.8)), .5)
    cv.paint(RAIL, cv.lines(cv.mask(), trams, cv.w(1.1)), .85)
    cv.paint(RAIL, cv.lines(cv.mask(), rail_main, cv.w(2.2)))
    cv.paint((250, 247, 238), cv.lines(cv.mask(), [s for pts in rail_main for s in dashes(pts, .01, .01)], cv.w(1.0), round_caps=False))

    # Bridges over everything else, lowest layer first.
    bridges = [r for r in f['roads'] if r['bridge'] and r['cls'] != 'path']
    for layer in sorted({r['layer'] for r in bridges}):
        on_layer = [r for r in bridges if r['layer'] == layer]
        for cls in ROAD_ORDER:
            items = [r['pts'] for r in on_layer if r['cls'] == cls]
            if not items:
                continue
            fill, casing, fw, cw = ROAD[cls]
            if cls == 'service':
                fw, cw = 1.0, 1.8
            big = cls in ('motorway', 'trunk', 'primary', 'secondary')
            cv.paint(BRIDGE_CASING, cv.lines(cv.mask(), items, cv.w(cw + (1.6 if big else 1.0)), round_caps=False))
            cv.paint(hexc(fill), cv.lines(cv.mask(), items, cv.w(fw), round_caps=False))
    rail_bridges = [r['pts'] for r in f['rails'] if r['bridge'] and not r['tunnel']]
    if rail_bridges:
        cv.paint(BRIDGE_CASING, cv.lines(cv.mask(), rail_bridges, cv.w(3.4), round_caps=False))
        cv.paint(hexc('#d9d1c2'), cv.lines(cv.mask(), rail_bridges, cv.w(1.8), round_caps=False))
        cv.paint(RAIL, cv.lines(cv.mask(), rail_bridges, cv.w(.9), round_caps=False))
    log(f'  rail and bridges {time.time() - t0:.0f} s')

    final = cv.image.resize((OUT, OUT), Image.LANCZOS)
    log(f'render: {time.time() - t0:.0f} s')
    return final, np.array(water.resize((OUT // 4, OUT // 4), Image.BOX)) > 127


def flat(points, digits=3):
    return [round(v, digits) for p in points for v in p]


def write_city(city_layout, path):
    """The 3D city as little-endian int16 records, read by city.js (see the record layouts there)."""
    import city
    rows = []
    for x, z, w, d, yaw, h, kind, tier in city_layout['buildings']:
        rows += [x * 2000, z * 2000, w * 8000, d * 8000, yaw / math.pi * 32000, h * 8000, kind, tier]
    for x, z, species, scale, tier in city_layout['trees']:
        rows += [x * 2000, z * 2000, species + 16 * tier, scale * 1000]
    for x, z, size, yaw, church, minarets in city_layout['worship']:
        rows += [x * 2000, z * 2000, size * 8000, yaw / math.pi * 32000, church, minarets]
    data = np.clip(np.round(np.array(rows, np.float64)), -32768, 32767).astype('<i2')
    data.tofile(path)
    return {'file': os.path.basename(path), 'buildings': len(city_layout['buildings']), 'trees': len(city_layout['trees']),
            'worship': len(city_layout['worship']), 'buildingModels': [name for name, _ in city.TYPES], 'treeModels': city.TREES}


def write_data(f, water, path):
    import city
    import layout
    t0 = time.time()
    on, off = layout.properties()
    land = [flat(simplify(ring, .0025)) for ring in f['land'] if abs(geo.area(ring)) > 1e-4]
    lakes = [flat(simplify(ring, .0025)) for ring in f['lakes'] if abs(geo.area(ring)) > 1e-4]
    landmarks = layout.landmarks(f['buildings'])
    print('laying out the city:')
    town = city.layout(f, landmarks)
    stats = write_city(town, os.path.join(os.path.dirname(path), 'city.bin'))
    import transport
    moving = transport.build(f, town['bridges'], os.path.join(os.path.dirname(path), 'transport.bin'))
    data = {
        'about': 'Generated by tools/map/build_map.py from OpenStreetMap data (© OpenStreetMap contributors, ODbL; buildings, streets and land use via OpenMapTiles). Board units: x east, z south.',
        'frame': {'lon': geo.LON0, 'lat': geo.LAT0, 'km': KM, 'half': HALF},
        'land': land, 'lakes': lakes,
        'city': stats,
        'transport': moving,
        'bridges': [{'name': b['name'], 'model': b['model'], 'a': [round(v, 4) for v in b['a']], 'b': [round(v, 4) for v in b['b']], 'width': round(b['width'], 4)} for b in town['bridges']],
        'landmarks': [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in item.items()} for item in landmarks],
        'ferries': [{'name': l['name'], 'size': l['size'], 'points': [[round(x, 3), round(z, 3)] for x, z in l['points']], 'stops': l['stops'], 'piers': l['piers']} for l in f['lines']],
        'properties': [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in p.items()} for p in on],
        'offmap': [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in p.items()} for p in off],
        'labels': [{k: (round(v, 3) if isinstance(v, float) else ([[round(a, 3), round(b, 3)] for a, b in v] if k == 'path' else v)) for k, v in l.items()} for l in layout.labels()],
    }
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write('// Generated by tools/map/build_map.py from OpenStreetMap data. Do not edit by hand.\n')
        fh.write('// Map data © OpenStreetMap contributors (ODbL); buildings, streets and land use via OpenMapTiles.\n')
        fh.write('export default ' + body + ';\n')
    print(f'wrote {path}: {len(data["landmarks"])} landmarks, {len(data["bridges"])} bridges, {len(f["lines"])} ferry lines, '
          f'{sum(len(r) for r in land) // 2} shore points, {os.path.getsize(path) // 1024} KB; city.bin: {stats["buildings"]} buildings, '
          f'{stats["trees"]} trees, {stats["worship"]} places of worship, {os.path.getsize(os.path.join(os.path.dirname(path), "city.bin")) // 1024} KB, in {time.time() - t0:.0f} s')


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(1)
    cache = args[0]
    ss = int(args[args.index('--ss') + 1]) if '--ss' in args else 3
    preview = args[args.index('--preview') + 1] if '--preview' in args else None
    f = read(cache)
    import layout
    water = layout.Water(f['land'], f['lakes'])
    f['lines'] = layout.ferry_lines(water)
    os.makedirs(OUT_DIR, exist_ok=True)
    write_data(f, water, os.path.join(OUT_DIR, 'istanbul.js'))
    if '--data-only' in args:
        return
    image, _ = render(f, ss)
    image.save(os.path.join(OUT_DIR, 'istanbul.webp'), 'WEBP', quality=88, method=6)
    print('wrote', os.path.join(OUT_DIR, 'istanbul.webp'), os.path.getsize(os.path.join(OUT_DIR, 'istanbul.webp')) // 1024, 'KB')
    if preview:
        os.makedirs(preview, exist_ok=True)
        image.resize((1024, 1024), Image.LANCZOS).save(os.path.join(preview, 'map-small.png'))
        for name, (cx, cy) in {'historic': (1150, 1600), 'kadikoy': (1950, 2250), 'beyoglu': (1250, 1150), 'goldenhorn': (500, 950)}.items():
            image.crop((cx - 400, cy - 300, cx + 400, cy + 300)).save(os.path.join(preview, f'crop-{name}.png'))


if __name__ == '__main__':
    main()
