"""Roads, railways and train routes for the 3D city, written to assets/map/transport.bin for city.js.

Streets from tertiary up and every railway out of its tunnels become chains: the map's pieces joined end to end
wherever exactly two of a kind meet, simplified, and lifted where they cross on a bridge, with ramps down to the
ground along the chain (and on into the roads that meet a raised end). Nothing is drawn inside the big bridges,
which are models of their own. Trains run on routes: the longest ways through each kind of line that go
straight on at the switches.

transport.bin is little-endian int16:
  chains: type, count, then count × (x ×6500, z ×6500, lift ×1e6)
  routes: train, count, then count × (x ×6500, z ×6500, lift ×1e6)
type indexes ROADS (plus 8 for one carriageway of a divided road, drawn ONEWAY as wide), or 16 + RAILS; train
indexes TRAINS, plus 8 for a loop the trains go round. Lift is the height above the map in board units.
"""
import math
import os
from collections import defaultdict

import numpy as np

from geo import KM, simplify, to_board

METRE = 1 / (KM * 1000)
WIDE = 1.6                    # streets and railways are drawn this much wider than they are, so they read
ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'link']
ROAD_M = {'motorway': 28, 'trunk': 24, 'primary': 18, 'secondary': 14, 'tertiary': 12, 'link': 9}
RAILS = ['rail', 'tram', 'light_rail', 'subway', 'narrow_gauge', 'funicular', 'monorail', 'siding']
RAIL_M = {'tram': 6}          # every other track bed is 10 m
TRAINS = ['commuter', 'metro', 'tram', 'heritage']
ONEWAY = .55                  # one carriageway of a divided road, as a share of the whole road's width
DECK = 7 * METRE * 1.6        # one bridge level, raised like the city's storeys
SCALE, LIFT = 6500, 1e6

# The nostalgic trams: up İstiklal from Tünel to Taksim (every point within 400 m of the line between them), and
# round Kadıköy and Moda (every point in the box); lon, lat.
ISTIKLAL = ((28.9738, 41.0283), (28.9866, 41.0369))
MODA = ((29.017, 40.977), (29.042, 40.996))


def heritage(pts):
    (ax, az), (bx, bz) = to_board(*ISTIKLAL[0]), to_board(*ISTIKLAL[1])
    dx, dz = bx - ax, bz - az
    length = math.hypot(dx, dz)
    def off(x, z):
        t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / length ** 2))
        return math.hypot(x - ax - dx * t, z - az - dz * t)
    if all(off(x, z) < 400 * METRE for x, z in pts):
        return True
    (x0, z1), (x1, z0) = to_board(*MODA[0]), to_board(*MODA[1])
    return all(x0 < x < x1 and z0 < z < z1 for x, z in pts)


def width(kind):
    """A road or railway's drawn width in board units."""
    metres = ROAD_M.get(kind) or RAIL_M.get(kind, 10)
    return metres * METRE * WIDE


class Nodes:
    """Ends of lines that meet. The map's tiles cut every line at their edges, and the two halves of a cut can miss
    each other by a metre, so ends closer than TOL are one node."""
    TOL = .0009

    def __init__(self):
        self.cells, self.pts = defaultdict(list), []

    def __call__(self, p):
        cx, cz = math.floor(p[0] / self.TOL), math.floor(p[1] / self.TOL)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for i in self.cells[(cx + dx, cz + dz)]:
                    q = self.pts[i]
                    if abs(q[0] - p[0]) <= self.TOL and abs(q[1] - p[1]) <= self.TOL:
                        return i
        self.pts.append(p)
        self.cells[(cx, cz)].append(len(self.pts) - 1)
        return len(self.pts) - 1


key = Nodes()


def _outside_bridges(pts, rects):
    """Split a line where it runs inside a bridge model's rectangle."""
    if not rects:
        return [pts]
    def inside(x, z):
        for ax, az, ux, uz, length, half in rects:
            u, v = (x - ax) * ux + (z - az) * uz, -(x - ax) * uz + (z - az) * ux
            if -.02 < u < length + .02 and abs(v) < half:
                return True
        return False
    out, run = [], []
    for p in pts:
        if inside(*p):
            if len(run) > 1:
                out.append(run)
            run = []
        else:
            run.append(p)
    if len(run) > 1:
        out.append(run)
    return out


def pieces_of(f, bridges):
    rects = []
    for b in bridges:
        (ax, az), (bx, bz) = b['a'], b['b']
        length = math.hypot(bx - ax, bz - az) or 1e-9
        rects.append((ax, az, (bx - ax) / length, (bz - az) / length, length, b['width'] / 2 + .025))
    pieces = []
    for r in f['roads']:
        if r['cls'] not in ROAD_M or r['tunnel']:
            continue
        lift = DECK * min(3, max(1, r.get('layer', 0))) if r['bridge'] else 0
        for pts in _outside_bridges(r['pts'], rects):
            pieces.append({'type': ROADS.index(r['cls']) + (8 if r.get('oneway') else 0), 'pts': pts, 'lift': lift})
    for r in f['rails']:
        if r['tunnel'] or r['kind'] not in RAILS:
            continue
        lift = DECK * min(3, max(1, r.get('layer', 0))) if r['bridge'] else 0
        for pts in _outside_bridges(r['pts'], rects):
            pieces.append({'type': 16 + RAILS.index(r['kind']), 'pts': pts, 'lift': lift})
    return [p for p in pieces if len(p['pts']) > 1]


def join(pieces):
    """Chains: pieces of one type joined where exactly two pieces meet. Each vertex keeps its bridge lift."""
    ends = defaultdict(list)
    for i, p in enumerate(pieces):
        ends[key(p['pts'][0])].append(i)
        ends[key(p['pts'][-1])].append(i)
    used = [False] * len(pieces)
    chains = []

    def follow(pts, lifts, kind):
        while True:
            node = key(pts[-1])
            there = [j for j in ends[node] if not used[j]]
            if len(ends[node]) != 2 or len(there) != 1 or pieces[there[0]]['type'] != kind:
                return
            j = there[0]
            used[j] = True
            q = pieces[j]['pts'] if key(pieces[j]['pts'][0]) == node else pieces[j]['pts'][::-1]
            if len(q) < 2:
                continue
            lifts[-1] = max(lifts[-1], pieces[j]['lift'])
            pts += q[1:]
            lifts += [pieces[j]['lift']] * (len(q) - 1)

    for i, p in enumerate(pieces):
        if used[i]:
            continue
        used[i] = True
        pts, lifts = list(p['pts']), [p['lift']] * len(p['pts'])
        follow(pts, lifts, p['type'])
        pts.reverse(); lifts.reverse()
        follow(pts, lifts, p['type'])
        chains.append({'type': p['type'], 'pts': pts, 'lifts': lifts})
    return chains


def shape(chain, tolerance=.0004):
    """Simplify a chain's flat runs; keep every vertex where it is raised."""
    pts, lifts = chain['pts'], chain['lifts']
    if not any(lifts):
        chain['pts'] = simplify(pts, tolerance)
        chain['lifts'] = [0] * len(chain['pts'])
        return chain
    # A raised chain is cut finer, so its ramps can bend.
    out, out_lifts = [pts[0]], [lifts[0]]
    for (x0, z0), (x1, z1), l0, l1 in zip(pts, pts[1:], lifts, lifts[1:]):
        steps = max(1, int(math.hypot(x1 - x0, z1 - z0) / .012))
        for k in range(1, steps + 1):
            t = k / steps
            out.append((x0 + (x1 - x0) * t, z0 + (z1 - z0) * t))
            out_lifts.append(l1 if t == 1 else (l0 if l0 == l1 else min(l0, l1)))
    chain['pts'], chain['lifts'] = out, out_lifts
    return chain


def ramps(chains):
    """Heights: a bridge at its deck, the ground at 0, and between them ramps along the chain about 25 deck
    heights long. A chain whose end meets a raised end of another starts raised and ramps down."""
    def lengths(pts):
        s = [0.0]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            s.append(s[-1] + math.hypot(x1 - x0, z1 - z0))
        return s

    def densify(c):
        out, lifts = [c['pts'][0]], [c['lifts'][0]]
        for (x0, z0), (x1, z1), l1 in zip(c['pts'], c['pts'][1:], c['lifts'][1:]):
            steps = max(1, int(math.hypot(x1 - x0, z1 - z0) / .012))
            out += [(x0 + (x1 - x0) * k / steps, z0 + (z1 - z0) * k / steps) for k in range(1, steps + 1)]
            lifts += [0] * (steps - 1) + [l1]
        c['pts'], c['lifts'], c['s'], c['fine'] = out, lifts, lengths(out), True

    for c in chains:
        c['s'] = lengths(c['pts'])
        c['height'] = list(c['lifts'])
        c['fine'] = any(c['lifts'])
    for _ in range(3):
        raised = defaultdict(float)
        for c in chains:
            for end in (0, -1):
                raised[key(c['pts'][end])] = max(raised[key(c['pts'][end])], c['height'][end])
        for c in chains:
            peaks = [(s, h) for s, h in zip(c['s'], c['lifts']) if h > 0]
            for end, s in ((0, 0.0), (-1, c['s'][-1])):
                h = raised[key(c['pts'][end])]
                if h > c['lifts'][end]:
                    peaks.append((s, h))
            if not peaks:
                continue
            if not c['fine']:
                densify(c)
                peaks = [(c['s'][-1] if s else 0.0, h) for s, h in peaks]
            heights = []
            for s, own in zip(c['s'], c['lifts']):
                best = own
                for ps, ph in peaks:
                    reach = ph * 25
                    t = abs(s - ps) / reach
                    if t < 1:
                        u = 1 - t
                        best = max(best, ph * u * u * (3 - 2 * u))
                heights.append(best)
            c['height'] = heights
    return chains


def routes(chains, log=print):
    """The ways the trains run: from each end of a line, straight on at every switch, as far as it goes."""
    groups = {'commuter': {'rail', 'narrow_gauge'}, 'metro': {'light_rail', 'subway', 'monorail'}, 'tram': {'tram'}}
    found = []
    for train, kinds in groups.items():
        mine = [c for c in chains if c['type'] >= 16 and RAILS[c['type'] - 16] in kinds]
        at = defaultdict(list)
        for i, c in enumerate(mine):
            at[key(c['pts'][0])].append((i, 0))
            at[key(c['pts'][-1])].append((i, -1))

        def heading(c, end):
            pts = c['pts'] if end == 0 else c['pts'][::-1]
            x0, z0 = pts[0]
            for x, z in pts[1:]:
                if math.hypot(x - x0, z - z0) > .015:
                    break
            d = math.hypot(x - x0, z - z0) or 1
            return (x - x0) / d, (z - z0) / d

        def walk(i, end):
            seen, pts, hs = {i}, [], []
            while True:
                c = mine[i]
                p, h = (c['pts'], c['height']) if end == 0 else (c['pts'][::-1], c['height'][::-1])
                pts += p if not pts else p[1:]
                hs += h if not hs else h[1:]
                node = key(p[-1])
                out = heading(c, -1 if end == 0 else 0)
                out = (-out[0], -out[1])
                best, pick = math.cos(math.radians(35)), None
                for j, e in at[node]:
                    if j in seen:
                        continue
                    d = heading(mine[j], e)
                    dot = d[0] * out[0] + d[1] * out[1]
                    if dot > best:
                        best, pick = dot, (j, e)
                if not pick:
                    return pts, hs, seen
                i, end = pick
                seen.add(i)

        candidates = []
        # From every end of the line, then from every piece in both directions (which finds the loops).
        starts = [list_[0] for list_ in at.values() if len(list_) == 1] + [(i, end) for i in range(len(mine)) for end in (0, -1)]
        for i, end in starts:
            pts, hs, seen = walk(i, end)
            s = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))
            candidates.append((s, pts, hs, seen))
        candidates.sort(key=lambda c: -c[0])
        taken = set()
        shortest = .5 if train != 'tram' else .3
        picked = 0
        for s, pts, hs, seen in candidates:
            if s < shortest or picked >= (10 if train == 'tram' else 6):
                break
            if len(seen & taken) > .3 * len(seen):
                continue
            taken |= seen
            picked += 1
            kind = train
            if train == 'tram' and heritage(pts):
                kind = 'heritage'
            loop = math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < .004
            found.append({'train': TRAINS.index(kind) + (8 if loop else 0), 'pts': pts, 'height': hs, 'length': s})
    log(f'  train routes: ' + ', '.join(f"{TRAINS[r['train'] & 7]}{' loop' if r['train'] & 8 else ''} {r['length'] * KM:.1f} km" for r in found))
    return found


def build(f, bridges, path, log=print):
    pieces = pieces_of(f, bridges)
    chains = [shape(c) for c in join(pieces)]
    chains = [c for c in chains if len(c['pts']) > 1]
    ramps(chains)
    lines = routes(chains, log)
    rows = []
    for c in chains:
        rows += [c['type'], len(c['pts'])]
        for (x, z), h in zip(c['pts'], c['height']):
            rows += [x * SCALE, z * SCALE, h * LIFT]
    for r in lines:
        pts = simplify(r['pts'], .0002) if not any(r['height']) else r['pts']
        hs = r['height'] if any(r['height']) else [0] * len(pts)
        rows += [r['train'], len(pts)]
        for (x, z), h in zip(pts, hs):
            rows += [x * SCALE, z * SCALE, h * LIFT]
    data = np.clip(np.round(np.array(rows, np.float64)), -32768, 32767).astype('<i2')
    data.tofile(path)
    road_km = sum(c['s'][-1] for c in chains if c['type'] < 16) * KM
    rail_km = sum(c['s'][-1] for c in chains if c['type'] >= 16) * KM
    verts = sum(len(c['pts']) for c in chains)
    log(f'  transport: {len(chains)} chains ({road_km:.0f} km of road, {rail_km:.0f} km of track), {verts} points, '
        f'{sum(1 for c in chains if any(c["height"]))} raised, {len(lines)} train routes, {os.path.getsize(path) // 1024} KB')
    return {'file': os.path.basename(path), 'chains': len(chains), 'routes': len(lines), 'roads': ROADS, 'rails': RAILS,
            'trains': TRAINS, 'widths': {k: round(width(k), 5) for k in ROADS + RAILS}, 'oneway': ONEWAY}
