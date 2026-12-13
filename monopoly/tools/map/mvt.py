"""A small reader for Mapbox Vector Tiles (protobuf), enough for OpenMapTiles data: layers, features with their
properties, and geometry as lon/lat. No dependencies.
"""
import gzip
import math


def _varint(buf, i):
    shift = result = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7f) << shift
        if b < 0x80:
            return result, i
        shift += 7


def _fields(buf):
    """Yield (field number, wire type, value) over a protobuf message; length-delimited values are memoryviews."""
    i, n = 0, len(buf)
    while i < n:
        key, i = _varint(buf, i)
        field, wire = key >> 3, key & 7
        if wire == 0:
            value, i = _varint(buf, i)
        elif wire == 1:
            value = bytes(buf[i:i + 8])
            i += 8
        elif wire == 2:
            length, i = _varint(buf, i)
            value = buf[i:i + length]
            i += length
        elif wire == 5:
            value = bytes(buf[i:i + 4])
            i += 4
        else:
            raise ValueError(f'unsupported wire type {wire}')
        yield field, wire, value


def _packed(buf):
    out, i, n = [], 0, len(buf)
    while i < n:
        v, i = _varint(buf, i)
        out.append(v)
    return out


def _value(buf):
    import struct
    for field, wire, v in _fields(buf):
        if field == 1:
            return bytes(v).decode('utf-8')
        if field == 2:
            return struct.unpack('<f', v)[0]
        if field == 3:
            return struct.unpack('<d', v)[0]
        if field in (4, 5):
            return v
        if field == 6:
            return (v >> 1) ^ -(v & 1)
        if field == 7:
            return bool(v)
    return None


def _zigzag(v):
    return (v >> 1) ^ -(v & 1)


def _geometry(cmds):
    """Decode a geometry command stream into a list of parts (lists of (x, y) in tile units)."""
    parts, cur, x, y, i = [], None, 0, 0, 0
    while i < len(cmds):
        cmd, count = cmds[i] & 7, cmds[i] >> 3
        i += 1
        if cmd == 1:  # MoveTo
            for _ in range(count):
                x += _zigzag(cmds[i])
                y += _zigzag(cmds[i + 1])
                i += 2
                cur = [(x, y)]
                parts.append(cur)
        elif cmd == 2:  # LineTo
            for _ in range(count):
                x += _zigzag(cmds[i])
                y += _zigzag(cmds[i + 1])
                i += 2
                cur.append((x, y))
        elif cmd == 7:  # ClosePath
            if cur:
                cur.append(cur[0])
    return parts


def read_tile(data, z, tx, ty, layers=None):
    """{layer name: [ {'type': 1|2|3, 'props': {...}, 'parts': [[(lon, lat), ...], ...]} ]}.
    Polygon parts keep the tile's ring order: outer rings, each followed by its holes."""
    if data[:2] == b'\x1f\x8b':
        data = gzip.decompress(data)
    buf = memoryview(data)
    out = {}
    count = 2 ** z
    for field, wire, layer in _fields(buf):
        if field != 3:
            continue
        name, extent, keys, values, feats = None, 4096, [], [], []
        for f, w, v in _fields(layer):
            if f == 1:
                name = bytes(v).decode('utf-8')
            elif f == 2:
                feats.append(v)
            elif f == 3:
                keys.append(bytes(v).decode('utf-8'))
            elif f == 4:
                values.append(_value(v))
            elif f == 5:
                extent = v
        if layers and name not in layers:
            continue
        items = []
        for feat in feats:
            tags, gtype, geom = [], 0, []
            for f, w, v in _fields(feat):
                if f == 2:
                    tags = _packed(v)
                elif f == 3:
                    gtype = v
                elif f == 4:
                    geom = _packed(v)
            props = {keys[tags[k]]: values[tags[k + 1]] for k in range(0, len(tags) - 1, 2)}
            parts = []
            for part in _geometry(geom):
                ll = []
                for px, py in part:
                    lon = (tx + px / extent) / count * 360 - 180
                    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + py / extent) / count))))
                    ll.append((lon, lat))
                parts.append(ll)
            items.append({'type': gtype, 'props': props, 'parts': parts})
        out[name] = items
    return out


def ring_area(ring):
    """Signed area of a lon/lat ring; positive when it runs clockwise in tile space (north-up, y down),
    which the vector tile spec uses for outer rings."""
    s = 0.0
    for i in range(len(ring) - 1):
        (x1, y1), (x2, y2) = ring[i], ring[i + 1]
        s += x1 * y2 - x2 * y1
    return -s / 2


def polygons(parts):
    """Group a polygon feature's rings into (outer, [holes]) by winding."""
    out = []
    for ring in parts:
        if len(ring) < 4:
            continue
        a = ring_area(ring)
        if a > 0 or not out:
            out.append((ring, []))
        else:
            out[-1][1].append(ring)
    return out
