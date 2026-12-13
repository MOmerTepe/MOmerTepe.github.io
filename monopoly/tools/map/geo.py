"""Geometry for the map builder: the board projection, OSM element parsing, coastline assembly and clipping.

Board units: x runs east, z runs south, (0, 0) is the middle of the board; the map fills -HALF..HALF both ways.
"""
import json
import math
import os

R_EARTH = 6371008.8

# The map's frame: the point at the middle of the board and how many kilometres one board unit covers.
# Chosen so the Bosphorus mouth lies under the dice arena, the Golden Horn runs to its end at Eyüp on the left,
# the 15 July bridge crosses near the top, and Kadıköy and Moda sit above the Sea of Marmara at the bottom right.
LON0, LAT0, KM = 29.0033, 41.0200, 1.35
HALF = 4.5


def to_board(lon, lat):
    x = R_EARTH * math.cos(math.radians(LAT0)) * math.radians(lon - LON0) / 1000 / KM
    z = -R_EARTH * math.radians(lat - LAT0) / 1000 / KM
    return x, z


def to_lonlat(x, z):
    lon = LON0 + math.degrees(x * KM * 1000 / (R_EARTH * math.cos(math.radians(LAT0))))
    lat = LAT0 - math.degrees(z * KM * 1000 / R_EARTH)
    return lon, lat


def load(cache, name):
    path = os.path.join(cache, name + '.json')
    if not os.path.exists(path):
        return []
    with open(path, encoding='utf-8') as f:
        return json.load(f)['elements']


def load_many(cache, prefix):
    out, seen = [], set()
    for name in sorted(os.listdir(cache)):
        if name.startswith(prefix) and name.endswith('.json'):
            for e in load(cache, name[:-5]):
                key = (e['type'], e['id'])
                if key not in seen:
                    seen.add(key)
                    out.append(e)
    return out


def line(geometry):
    return [to_board(p['lon'], p['lat']) for p in geometry if p]


def join_rings(parts):
    """Join open ways (lists of points) end to end into closed rings. Returns (rings, leftovers)."""
    key = lambda p: (round(p[0], 7), round(p[1], 7))
    pool = [list(w) for w in parts if len(w) >= 2]
    rings, loose = [], []
    while pool:
        cur = pool.pop()
        while key(cur[0]) != key(cur[-1]):
            for i, w in enumerate(pool):
                if key(w[0]) == key(cur[-1]):
                    cur = cur + w[1:]
                elif key(w[-1]) == key(cur[-1]):
                    cur = cur + w[::-1][1:]
                elif key(w[-1]) == key(cur[0]):
                    cur = w + cur[1:]
                elif key(w[0]) == key(cur[0]):
                    cur = w[::-1] + cur[1:]
                else:
                    continue
                pool.pop(i)
                break
            else:
                break
        (rings if key(cur[0]) == key(cur[-1]) and len(cur) >= 4 else loose).append(cur)
    return rings, loose


def polygons(element):
    """An area element (closed way or multipolygon relation) as a list of (outer, [inners]) in board units."""
    if element['type'] == 'way':
        pts = line(element.get('geometry', []))
        if len(pts) >= 4 and pts[0] == pts[-1]:
            return [(pts, [])]
        return []
    outers, inners = [], []
    for m in element.get('members', []):
        if m.get('type') != 'way' or not m.get('geometry'):
            continue
        (inners if m.get('role') == 'inner' else outers).append(line(m['geometry']))
    outer_rings, _ = join_rings(outers)
    inner_rings, _ = join_rings(inners)
    result = [(ring, []) for ring in outer_rings]
    for hole in inner_rings:
        for ring, holes in result:
            if inside(ring, *hole[0]):
                holes.append(hole)
                break
    return result


def area(ring):
    """Signed area in board units (positive when the ring runs counter-clockwise as the north-up map is seen)."""
    s = 0.0
    for i in range(len(ring) - 1):
        (x1, z1), (x2, z2) = ring[i], ring[i + 1]
        s += x1 * z2 - x2 * z1
    return -s / 2


def inside(ring, x, z):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            hit = not hit
        j = i
    return hit


def centroid(ring):
    a = cx = cz = 0.0
    for i in range(len(ring) - 1):
        (x1, z1), (x2, z2) = ring[i], ring[i + 1]
        c = x1 * z2 - x2 * z1
        a += c
        cx += (x1 + x2) * c
        cz += (z1 + z2) * c
    if abs(a) < 1e-12:
        xs, zs = zip(*ring)
        return sum(xs) / len(xs), sum(zs) / len(zs)
    return cx / (3 * a), cz / (3 * a)


def simplify(points, tolerance):
    """Douglas-Peucker."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, az), (bx, bz) = points[a], points[b]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz) or 1e-12
        best, at = -1, -1
        for i in range(a + 1, b):
            px, pz = points[i]
            d = abs((px - ax) * dz - (pz - az) * dx) / length if (dx or dz) else math.hypot(px - ax, pz - az)
            if d > best:
                best, at = d, i
        if best > tolerance:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(points, keep) if k]


# ---- The coastline: OSM keeps the land on the left of each coastline way. ----

def _clip_segment(p, q, m):
    """Liang-Barsky against the square -m..m: (t0, t1) of the part inside, or None."""
    (x0, z0), (x1, z1) = p, q
    dx, dz = x1 - x0, z1 - z0
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, x0 + m), (dx, m - x0), (-dz, z0 + m), (dz, m - z0)):
        if pp == 0:
            if qq < 0:
                return None
        else:
            r = qq / pp
            if pp < 0:
                if r > t1:
                    return None
                t0 = max(t0, r)
            else:
                if r < t0:
                    return None
                t1 = min(t1, r)
    return t0, t1


def _clip_chain(points, m):
    pieces, cur = [], None
    for i in range(len(points) - 1):
        p, q = points[i], points[i + 1]
        hit = _clip_segment(p, q, m)
        if hit is None:
            if cur:
                pieces.append(cur)
                cur = None
            continue
        t0, t1 = hit
        a = (p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0)
        b = (p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1)
        if cur is None:
            cur = [a]
        elif t0 > 1e-12:
            pieces.append(cur)
            cur = [a]
        cur.append(b)
        if t1 < 1 - 1e-12:
            pieces.append(cur)
            cur = None
    if cur:
        pieces.append(cur)
    return pieces


def _perimeter(p, m):
    """Where a point on the square's edge lies, walking counter-clockwise round the north-up map
    from the bottom-left corner: 0..1 the bottom edge going east, 1..2 the right edge going north, and so on."""
    x, z = p
    d = {'bottom': abs(z - m), 'right': abs(x - m), 'top': abs(z + m), 'left': abs(x + m)}
    edge = min(d, key=d.get)
    if edge == 'bottom':
        return (x + m) / (2 * m)
    if edge == 'right':
        return 1 + (m - z) / (2 * m)
    if edge == 'top':
        return 2 + (m - x) / (2 * m)
    return 3 + (z + m) / (2 * m)


def coast_land(elements, m):
    """Land polygons inside the square -m..m, from the coastline ways. Returns a list of rings in board units."""
    ways = [e for e in elements if e['type'] == 'way' and len(e.get('nodes', [])) >= 2]
    by_first = {}
    for w in ways:
        by_first.setdefault(w['nodes'][0], []).append(w)
    used, chains = set(), []
    # Start chains at ways that nothing leads into, then pick up the closed loops that are left.
    leads_in = {w['nodes'][-1] for w in ways}
    order = [w for w in ways if w['nodes'][0] not in leads_in] + ways
    for w in order:
        if w['id'] in used:
            continue
        used.add(w['id'])
        nodes, geom = list(w['nodes']), list(w['geometry'])
        while nodes[-1] != nodes[0]:
            nxt = next((n for n in by_first.get(nodes[-1], []) if n['id'] not in used), None)
            if not nxt:
                break
            used.add(nxt['id'])
            nodes += nxt['nodes'][1:]
            geom += nxt['geometry'][1:]
        chains.append((nodes[0] == nodes[-1], line(geom)))
    islands, pieces = [], []
    for closed, pts in chains:
        if closed:
            xs, zs = zip(*pts)
            if max(xs) < -m or min(xs) > m or max(zs) < -m or min(zs) > m:
                continue
            islands.append(pts)
        else:
            for piece in _clip_chain(pts, m):
                a, b = _perimeter(piece[0], m), _perimeter(piece[-1], m)
                on_edge = lambda p: abs(abs(p[0]) - m) < 1e-6 or abs(abs(p[1]) - m) < 1e-6
                if not (on_edge(piece[0]) and on_edge(piece[-1])):
                    print(f'  coastline piece ends inside the frame at {piece[0]} / {piece[-1]}; skipped')
                    continue
                pieces.append({'path': piece, 'a': a, 'b': b})
    corners = [(-m, m), (m, m), (m, -m), (-m, -m)]  # t = 0, 1, 2, 3
    rings, used = [], [False] * len(pieces)
    for s0 in range(len(pieces)):
        if used[s0]:
            continue
        ring, s = [], s0
        for _ in range(len(pieces) + 1):
            used[s] = True
            ring += pieces[s]['path']
            tb = pieces[s]['b']
            nxt = min((j for j in range(len(pieces)) if not used[j] or j == s0), key=lambda j: (pieces[j]['a'] - tb) % 4)
            gap = (pieces[nxt]['a'] - tb) % 4
            for k in sorted(range(4), key=lambda k: (k - tb) % 4):
                if 0 < (k - tb) % 4 < gap:
                    ring.append(corners[k])
            if nxt == s0:
                break
            s = nxt
        ring.append(ring[0])
        rings.append(ring)
    lakes = []
    for ring in islands:
        # Islands run counter-clockwise on a north-up map; a loop the other way is water enclosed by land.
        (rings if area(ring) > 0 else lakes).append(ring)
    return rings, lakes
