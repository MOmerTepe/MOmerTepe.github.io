"""What stands on the map and what it says: the 3D landmarks, the ferry lines (routed through the water between
real piers), the board's properties at their real places, and the labels. build_map.py writes all of it to
assets/map/istanbul.js; the rest of the 3D city (buildings, trees, bridges) is laid out by city.py.
"""
import heapq
import math

import numpy as np
from PIL import Image, ImageDraw

import geo
from geo import HALF, KM, area, centroid, inside, simplify, to_board

UNIT_PER_KM = 1 / KM


def ll(lon, lat):
    return to_board(lon, lat)


# ---- Landmarks, at their OSM positions. kind: grand (Mosque_Grand), small (Mosque_Small), galata, maiden, station,
# tower (the broadcast tower), palace, lighthouse, keep (a tower with a pointed roof). r keeps houses and dice clear.
QIBLA = 151   # degrees east of north, from Istanbul

LANDMARKS = [
    # Models are in 100 m units (tools/build_city.py); city.js draws them at 2.5 times true size times scale. r is
    # the ground they need cleared of ordinary buildings and trees, in board units. Mosques face Mecca (their
    # courtyard away from it, along the footprint's own axes); yaw overrides where a footprint can't say.
    dict(key='sophia', kind='sophia', at=(28.98000, 41.00851), scale=1, yaw=-.559, r=.14),
    dict(key='bluemosque', kind='grand', at=(28.97665, 41.00541), scale=1, minarets=6, r=.17),
    dict(key='suleymaniye', kind='grand', at=(28.96382, 41.01624), scale=1, minarets=4, r=.17),
    dict(key='fatih', kind='grand', at=(28.94976, 41.01975), scale=.9, minarets=2, r=.15),
    dict(key='yenicami', kind='grand', at=(28.97208, 41.01695), scale=.72, minarets=2, r=.12),
    dict(key='beyazit', kind='grand', at=(28.96528, 41.01028), scale=.7, minarets=2, r=.12),
    dict(key='topkapi', kind='keep', at=(28.98262, 41.01170), scale=1.2, r=.03),
    dict(key='galata', kind='galata', at=(28.97421, 41.02563), scale=1.3, r=.03),
    dict(key='maiden', kind='maiden', at=(29.00406, 41.02111), scale=1.3, r=.05),
    dict(key='mihrimah', kind='small', at=(29.01597, 41.02682), scale=1.1, minarets=2, r=.06),
    dict(key='dolmabahce', kind='palace', at=(29.00030, 41.03905), scale=.6, yaw=.785, r=.17),
    dict(key='ortakoy', kind='small', at=(29.02679, 41.04731), scale=1, minarets=2, r=.05),
    dict(key='beylerbeyi', kind='palace', at=(29.04004, 41.04272), scale=.35, yaw=-1.92, r=.1),
    dict(key='haydarpasa', kind='station', at=(29.01884, 40.99620), scale=1, yaw=-2.094, r=.11),
    dict(key='camlica', kind='tower', at=(29.06554, 41.01637), scale=.6, r=.04),
    dict(key='camlicamosque', kind='grand', at=(29.07031, 41.03443), scale=1.05, minarets=6, r=.18),
    dict(key='ahirkapi', kind='lighthouse', at=(28.98546, 41.00631), scale=1.4, r=.02),
    dict(key='inciburnu', kind='lighthouse', at=(29.01492, 40.99256), scale=1.4, r=.02),
    dict(key='fenerbahce', kind='lighthouse', at=(29.03200, 40.96814), scale=1.4, r=.02),
]

# ---- Ferry piers and the lines between them (real Istanbul ferry lines). ----
PIERS = {
    'Eminönü': (28.9738, 41.0180), 'Karaköy': (28.9770, 41.0219), 'Kadıköy': (29.0222, 40.9928), 'Haydarpaşa': (29.0170, 40.9974),
    'Üsküdar': (29.0124, 41.0264), 'Beşiktaş': (29.0064, 41.0410), 'Kabataş': (28.9945, 41.0336), 'Kasımpaşa': (28.9684, 41.0302),
    'Fener': (28.9518, 41.0338), 'Balat': (28.9478, 41.0376), 'Hasköy': (28.9528, 41.0408), 'Ayvansaray': (28.9420, 41.0428),
    'Sütlüce': (28.9428, 41.0497), 'Eyüp': (28.9358, 41.0503),
}
LINES = [
    dict(name='Eminönü–Kadıköy', stops=['Eminönü', 'Kadıköy'], size=.5),
    dict(name='Karaköy–Haydarpaşa–Kadıköy', stops=['Karaköy', 'Haydarpaşa', 'Kadıköy'], size=.46),
    dict(name='Beşiktaş–Üsküdar', stops=['Beşiktaş', 'Üsküdar'], size=.44),
    dict(name='Eminönü–Üsküdar', stops=['Eminönü', 'Üsküdar'], size=.46),
    dict(name='Beşiktaş–Kadıköy', stops=['Beşiktaş', 'Kadıköy'], size=.48),
    dict(name='Haliç', stops=['Karaköy', 'Kasımpaşa', 'Fener', 'Balat', 'Hasköy', 'Ayvansaray', 'Sütlüce', 'Eyüp'], size=.32),
]

# ---- The board's properties at their real places (space index: lon, lat). Off the map to the north: Bebek, Emirgan.
PROPERTIES = {
    1: (28.9490, 41.0292), 3: (28.9516, 41.0296), 5: (28.9770, 41.0150), 6: (28.9775, 41.0242), 8: (28.9818, 41.0272),
    9: (28.9725, 41.0242), 11: (28.9830, 41.0318), 13: (28.9790, 41.0312), 14: (28.9760, 41.0335), 15: (29.0188, 40.9962),
    16: (29.0073, 41.0430), 18: (28.9935, 41.0505), 19: (28.9968, 41.0478), 21: (29.0265, 40.9905), 23: (29.0255, 40.9810),
    24: (29.0370, 40.9700), 25: (29.0145, 41.0250), 26: (29.0155, 41.0240), 27: (29.0305, 41.0365), 29: (29.0395, 41.0430),
    31: (29.0430, 41.0672), 35: (28.9940, 41.0332), 37: (28.97421, 41.02563), 39: (29.0012, 41.0392),
}
OFFMAP = {32: (29.0440, 41.0770), 34: (29.0555, 41.1050)}

# ---- Labels. kind: sea, sea-tr (the Turkish name under it), district, quarter, park, hill. Positions are lon/lat;
# a path (lon/lat points) sets text along a curve.
LABELS = [
    dict(t='SEA OF MARMARA', kind='sea', at=(28.9585, 40.9835)),
    dict(t='Marmara Denizi', kind='sea-tr', at=(28.9585, 40.9805)),
    dict(t='BOSPHORUS', kind='sea', path=[(29.0040, 41.0315), (29.0150, 41.0380), (29.0262, 41.0428)]),
    dict(t='İstanbul Boğazı', kind='sea-tr', path=[(29.0078, 41.0302), (29.0165, 41.0354), (29.0248, 41.0398)]),
    # In the wide reach between the Fener and Kasımpaşa piers, the Turkish name above, clear of Fener's label.
    dict(t='GOLDEN HORN', kind='sea', path=[(28.9531, 41.0321), (28.9579, 41.0307), (28.9631, 41.0285)]),
    dict(t='Haliç', kind='sea-tr', path=[(28.9538, 41.0332), (28.9586, 41.0318), (28.9638, 41.0296)]),
    dict(t='FATİH', kind='district', at=(28.9445, 41.0110)),
    dict(t='BEYOĞLU', kind='district', at=(28.9690, 41.0410)),
    dict(t='ŞİŞLİ', kind='district', at=(28.9872, 41.0595)),
    dict(t='BEŞİKTAŞ', kind='district', at=(29.0120, 41.0560)),
    dict(t='ÜSKÜDAR', kind='district', at=(29.0420, 41.0230)),
    dict(t='KADIKÖY', kind='district', at=(29.0420, 40.9860)),
    dict(t='Sultanahmet', kind='quarter', at=(28.9745, 41.0030)),
    dict(t='Hasköy', kind='quarter', at=(28.9504, 41.0455)),
    dict(t='Eminönü', kind='quarter', at=(28.9700, 41.0150)),
    dict(t='Kumkapı', kind='quarter', at=(28.9625, 41.0035)),
    dict(t='Aksaray', kind='quarter', at=(28.9505, 41.0085)),
    dict(t='Taksim', kind='quarter', at=(28.9858, 41.0372)),
    dict(t='Kasımpaşa', kind='quarter', at=(28.9640, 41.0350)),
    dict(t='Harbiye', kind='quarter', at=(28.9890, 41.0445)),
    dict(t='Ortaköy', kind='quarter', at=(29.0225, 41.0510)),
    dict(t='Harem', kind='quarter', at=(29.0150, 41.0085)),
    dict(t='Altunizade', kind='quarter', at=(29.0450, 41.0215)),
    dict(t='Acıbadem', kind='quarter', at=(29.0450, 41.0035)),
    dict(t='Gülhane Parkı', kind='park', at=(28.9815, 41.0137)),
    dict(t='Yıldız Parkı', kind='park', at=(29.0130, 41.0485)),
    dict(t='Karacaahmet', kind='park', at=(29.0225, 41.0155)),
    dict(t='Çamlıca Tepesi · 268 m', kind='hill', at=(29.0700, 41.0270)),
]


# ---- A coarse raster of the water, for routing ferries and checking what is wet. ----

class Water:
    def __init__(self, land_rings, lakes, size=900):
        self.size = size
        self.k = size / (2 * HALF)
        im = Image.new('L', (size, size), 255)
        d = ImageDraw.Draw(im)
        for ring in land_rings:
            d.polygon([((x + HALF) * self.k, (z + HALF) * self.k) for x, z in ring], fill=0)
        for ring in lakes:
            d.polygon([((x + HALF) * self.k, (z + HALF) * self.k) for x, z in ring], fill=255)
        self.wet = np.array(im) > 127
        from build_map import distance_from
        self.shore = distance_from(~self.wet, 64) / self.k   # distance to land, board units

    def cell(self, x, z):
        return int((z + HALF) * self.k), int((x + HALF) * self.k)

    def point(self, row, col):
        return (col + .5) / self.k - HALF, (row + .5) / self.k - HALF

    def is_wet(self, x, z):
        r, c = self.cell(x, z)
        return 0 <= r < self.size and 0 <= c < self.size and self.wet[r, c]

    def snap(self, x, z, clearance=.03):
        """The nearest water cell at least clearance from the shore."""
        r0, c0 = self.cell(x, z)
        best = None
        for rad in range(1, 60):
            for r in range(r0 - rad, r0 + rad + 1):
                for c in range(c0 - rad, c0 + rad + 1):
                    if 0 <= r < self.size and 0 <= c < self.size and self.wet[r, c] and self.shore[r, c] >= clearance:
                        d = (r - r0) ** 2 + (c - c0) ** 2
                        if best is None or d < best[0]:
                            best = (d, r, c)
            if best:
                return best[1], best[2]
        raise ValueError(f'no water near {x:.2f}, {z:.2f}')

    def route(self, a, b):
        """A* through the water from cell a to cell b, preferring to keep off the shore, as board points."""
        size, wet, shore = self.size, self.wet, self.shore
        cost_here = 1 + 5 * np.exp(-shore / .07)
        moves = [(-1, 0, 1), (1, 0, 1), (0, -1, 1), (0, 1, 1), (-1, -1, 1.4142), (-1, 1, 1.4142), (1, -1, 1.4142), (1, 1, 1.4142)]
        open_, came, g = [(0, a)], {}, {a: 0}
        h = lambda p: math.hypot(p[0] - b[0], p[1] - b[1])
        while open_:
            _, cur = heapq.heappop(open_)
            if cur == b:
                break
            for dr, dc, step in moves:
                n = (cur[0] + dr, cur[1] + dc)
                if not (0 <= n[0] < size and 0 <= n[1] < size) or not wet[n]:
                    continue
                cand = g[cur] + step * cost_here[n]
                if cand < g.get(n, 1e18):
                    g[n] = cand
                    came[n] = cur
                    heapq.heappush(open_, (cand + h(n), n))
        path, cur = [b], b
        while cur != a:
            cur = came[cur]
            path.append(cur)
        return [self.point(r, c) for r, c in reversed(path)]


def smooth(points, rounds=3):
    """Chaikin corner cutting, keeping the ends."""
    for _ in range(rounds):
        out = [points[0]]
        for (ax, az), (bx, bz) in zip(points, points[1:]):
            out += [(ax * .75 + bx * .25, az * .75 + bz * .25), (ax * .25 + bx * .75, az * .25 + bz * .75)]
        out.append(points[-1])
        points = out
    return points


def ferry_lines(water):
    lines = []
    for line in LINES:
        cells = [water.snap(*ll(*PIERS[stop])) for stop in line['stops']]
        points, stops = [], []
        for i in range(len(cells) - 1):
            leg = water.route(cells[i], cells[i + 1])
            leg = simplify(smooth(simplify(leg, .006), 3), .004)
            if points:
                leg = leg[1:]
            else:
                stops.append(0)
            points += leg
            stops.append(len(points) - 1)
        lines.append(dict(name=line['name'], size=line['size'], points=points, stops=stops, piers=line['stops']))
    return lines


def footprint(b):
    outer = b['outer']
    a = abs(area(outer))
    cx, cz = centroid(outer)
    best, angle = 0, 0
    for (x1, z1), (x2, z2) in zip(outer, outer[1:]):
        length = math.hypot(x2 - x1, z2 - z1)
        if length > best:
            best, angle = length, math.atan2(z2 - z1, x2 - x1)
    return a, cx, cz, angle


def landmarks(buildings):
    out = []
    for item in LANDMARKS:
        x, z = ll(*item['at'])
        # Face the way the real building does: the longest side of the footprint under it.
        yaw = 0.0
        for b in buildings:
            x0, z0, x1, z1 = b.get('box', (1, 1, 0, 0))
            if x0 <= x <= x1 and z0 <= z <= z1 and inside(b['outer'], x, z):
                yaw = -footprint(b)[3]
                break
        if item['kind'] in ('grand', 'small'):
            # A mosque's prayer wall (the model's -z) faces Mecca: of the footprint's four axes, the one nearest.
            q = -math.radians(QIBLA)
            yaw = min((yaw + k * math.pi / 2 for k in range(-4, 5)), key=lambda c: abs((c - q + math.pi) % (2 * math.pi) - math.pi))
        yaw = item.get('yaw', yaw)
        entry = {k: v for k, v in item.items() if k not in ('at', 'yaw')}
        entry.update(x=x, z=z, yaw=round(yaw, 3))
        out.append(entry)
    return out


def labels():
    out = []
    for item in LABELS:
        entry = {'t': item['t'], 'kind': item['kind']}
        if 'path' in item:
            entry['path'] = [list(ll(*p)) for p in item['path']]
        else:
            entry['x'], entry['z'] = ll(*item['at'])
        out.append(entry)
    return out


def properties():
    on = [{'space': s, 'x': ll(*p)[0], 'z': ll(*p)[1]} for s, p in PROPERTIES.items()]
    off = []
    for s, p in OFFMAP.items():
        x, z = ll(*p)
        off.append({'space': s, 'x': x, 'z': z})
    return on, off
