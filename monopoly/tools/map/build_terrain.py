"""Bake the ground's height under the printed Istanbul map, for the board's relief (terrain.js).

  python -P tools/map/build_terrain.py <tile-folder>

Reads the elevation tiles of AWS Open Data's Terrain Tiles (Terrarium PNGs, zoom 13, about 14 m a pixel; over
Istanbul they come from SRTM) out of <tile-folder>, fetching any that are missing from
https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/<x>/<y>.png, and assets/map/istanbul.webp
(build_map.py's print) for where the water is. Writes assets/map/terrain.png: 768 px over the map's square, each
pixel the ground's true height in metres, packed in two bytes (red * 256 + green = (metres + 10) * 100).
- The water is -5 m, which terrain.js draws at the board's face, under the sea (water.js). Specks of blue in the
  print smaller than about 1.5 hectares (symbols, fountains) are land.
- The land is the survey's height smoothed over about 40 m (the radar survey reads roofs and treetops as
  ground in places), rising from 0 at the print's shore over the first 45 m inland.
- Under the card decks the ground is levelled to its average there, so the decks lie flat.
- Toward the map's printed border and under its title the ground comes down to the board's face, so the relief
  sits in the board like an inset.
terrain.js scales the heights down (RELIEF) and lifts the land to the sea's surface.
"""
import os
import sys
import time
import urllib.request

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_map import OUT_DIR, box_blur, distance_from  # noqa: E402
from geo import HALF, KM, LAT0, LON0, R_EARTH  # noqa: E402

SIZE = 768                     # pixels across the map's square (about 16 m each)
ZOOM = 13
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
WATER_M, COAST_M = -5.0, 45.0
SPECK_PX = 60                  # water smaller than this many pixels is a printed symbol, not water
# The map's printed border (city.js EDGE) and title box (CARTOUCHE), and how far inside them the ground takes to
# come down to the board.
EDGE = HALF - .085
CARTOUCHE = (-EDGE, -EDGE, 1.0, -3.6)
FADE = .35
# The card decks (scene.js DECKS, CARD, DECK_YAW): the printed place of each, its label included.
DECKS = [(-2.75, -2.75), (2.75, 2.75)]
DECK_HALF = (1.9 * .56 + .06, 1.2 * .58 + .3)
DECK_BLEND = .3


def tile_xy(lon, lat):
    n = 2 ** ZOOM
    x = (lon + 180) / 360 * n
    y = (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / np.pi) / 2 * n
    return x, y


def board_lonlat(x, z):
    lon = LON0 + np.degrees(x * KM * 1000 / (R_EARTH * np.cos(np.radians(LAT0))))
    lat = LAT0 - np.degrees(z * KM * 1000 / R_EARTH)
    return lon, lat


def mosaic(folder):
    """The tiles over the map as one array of heights in metres, and the tile column and row of its corner."""
    lon0, lat0 = board_lonlat(-HALF - .1, -HALF - .1)
    lon1, lat1 = board_lonlat(HALF + .1, HALF + .1)
    (fx0, fy0), (fx1, fy1) = tile_xy(lon0, lat0), tile_xy(lon1, lat1)
    xs, ys = range(int(fx0), int(fx1) + 1), range(int(fy0), int(fy1) + 1)
    out = np.zeros((256 * len(ys), 256 * len(xs)), np.float32)
    os.makedirs(folder, exist_ok=True)
    for j, ty in enumerate(ys):
        for i, tx in enumerate(xs):
            path = os.path.join(folder, f'{ZOOM}_{tx}_{ty}.png')
            if not os.path.exists(path):
                print('fetching', TILE_URL.format(z=ZOOM, x=tx, y=ty))
                urllib.request.urlretrieve(TILE_URL.format(z=ZOOM, x=tx, y=ty), path)
            rgb = np.array(Image.open(path).convert('RGB')).astype(np.float32)
            out[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    return out, xs[0], ys[0]


def bilinear(a, px, py):
    h, w = a.shape
    px, py = np.clip(px, 0, w - 1.001), np.clip(py, 0, h - 1.001)
    x0, y0 = np.floor(px).astype(np.int32), np.floor(py).astype(np.int32)
    fx, fy = px - x0, py - y0
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
            + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def drop_specks(water):
    """The water without its pieces smaller than SPECK_PX pixels (four-connected)."""
    img = Image.fromarray(water.astype(np.uint8) * 255)
    left, out = water.copy(), np.zeros_like(water)
    while left.any():
        y, x = divmod(int(np.argmax(left)), water.shape[1])
        ImageDraw.floodfill(img, (x, y), 128)
        piece = np.array(img) == 128
        if piece.sum() >= SPECK_PX:
            out |= piece
        left &= ~piece
        img.paste(0, mask=Image.fromarray(piece.astype(np.uint8) * 255))
    return out


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    t0 = time.time()
    tiles, tx0, ty0 = mosaic(sys.argv[1])
    m = 2 * HALF * KM * 1000 / SIZE
    c = (np.arange(SIZE) + .5) / SIZE * 2 * HALF - HALF
    x, z = np.meshgrid(c, c)
    tx, ty = tile_xy(*board_lonlat(x, z))
    survey = bilinear(tiles, (tx - tx0) * 256 - .5, (ty - ty0) * 256 - .5)
    print(f'survey {survey.min():.0f}..{survey.max():.0f} m  {time.time() - t0:.0f} s')

    rgb = np.array(Image.open(os.path.join(OUT_DIR, 'istanbul.webp')).convert('RGB')).astype(np.int16)
    wet = ((rgb[..., 2] - rgb[..., 0]) > 6).astype(np.float32)
    del rgb
    water = drop_specks(np.array(Image.fromarray(wet, 'F').resize((SIZE, SIZE), Image.BOX)) > .5)
    land = (~water).astype(np.float32)

    # The land's height, smoothed over the land alone so the sea's zero does not pull the shore down.
    e = np.maximum(survey, 0) * land
    weight = land.copy()
    for _ in range(3):
        e, weight = box_blur(e, 2), box_blur(weight, 2)
    e = np.where(water, 0, e / np.maximum(weight, 1e-4))

    # The decks' places, level.
    for dx, dz in DECKS:
        u = (x - dx) * .7071 + (z - dz) * .7071
        v = -(x - dx) * .7071 + (z - dz) * .7071
        out = np.maximum(np.abs(u) - DECK_HALF[0], np.abs(v) - DECK_HALF[1])
        pad = (out < 0) & ~water
        level = float(e[pad].mean()) if pad.any() else 0.0
        blend = smoothstep(0, DECK_BLEND, out)
        e = np.where(water, e, level + (e - level) * blend)
        print(f'deck at {dx:+.2f},{dz:+.2f}: level {level:.1f} m')
    inland = distance_from(water, COAST_M / m + 2) * m
    e *= smoothstep(0, COAST_M, inland)

    # Down to the board at the border and the title.
    edge = EDGE - np.maximum(np.abs(x), np.abs(z))
    x0, z0, x1, z1 = CARTOUCHE
    title = np.maximum(np.maximum(x0 - x, x - x1), np.maximum(z0 - z, z - z1))
    fade = smoothstep(0, FADE, edge) * smoothstep(0, FADE, title)
    e = np.where(water, WATER_M, e)
    e = WATER_M + (e - WATER_M) * fade

    v = np.round((e + 10) * 100).clip(0, 65535).astype(np.uint16)
    out = np.zeros((SIZE, SIZE, 3), np.uint8)
    out[..., 0], out[..., 1] = v >> 8, v & 255
    path = os.path.join(OUT_DIR, 'terrain.png')
    Image.fromarray(out, 'RGB').save(path, optimize=True)
    print(f'land up to {e.max():.0f} m, mean {e[~water].mean():.0f} m')
    print(f'wrote {path}: {SIZE} px, {os.path.getsize(path) // 1024} KB  {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
