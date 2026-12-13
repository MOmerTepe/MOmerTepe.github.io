"""Measure the water of the printed Istanbul map, for the board's moving sea (city.js).

  python -P tools/map/build_water.py

Reads assets/map/istanbul.webp (build_map.py's print) and writes assets/map/water.png, a 2048 px picture of the
same square in which each channel holds a distance, in metres, that the water shader reads back:
- red: signed distance to the edge of the printed water (+ out on the water, - on land, piers and bridges), from
  -24 to +24 m. The shader draws the sea's edge where it crosses zero, so it follows the print to the pixel.
- green: signed distance to the shore the waves break on, from -16 to +112 m. This shore leaves out the thin
  things that stand in the water on legs (bridges, jetties, the ferry lanes printed across it), so the surf runs
  along the quays and beaches and the sea flows under the bridges.
- blue: distance to that shore out to 2 km, square-rooted (blue = sqrt(d / 2000)): how deep and open the water
  is, for its colour, and (blurred) how much room the wind has to raise waves.
It also writes assets/map/water-exposure.png, 512 px and grey: how much sea the wind has to raise waves over
before they reach each bit of water (0 sheltered, 1 open to the Marmara), from the fetch upwind in 32
directions, each weighted by how often and how hard Istanbul's winds blow from it: the north-easterly poyraz most
often, the south-westerly lodos hardest. The surf breaks hardest where it is high.
The print's water is everything bluish: the sea's colours all have more blue than red, the land's never do.
"""
import json
import os
import sys
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_map import FINAL_M, OUT_DIR, box_blur, distance_from  # noqa: E402
from geo import HALF, KM  # noqa: E402

SIZE = 2048                       # the field's size in pixels
RAW_M, SHORE_IN, SHORE_OUT, DEEP_M = 24.0, 16.0, 112.0, 2000.0
LEG_PX = 3                        # things thinner than 2 * LEG_PX + 1 print pixels (about 28 m) stand on legs
EXPOSURE_SIZE, FETCH_M = 512, 20000.0
# Where the wind blows from (compass degrees) and how much its waves count: the poyraz (NNE-NE) is the commonest
# wind, the lodos (SSW-SW) the one that throws the biggest seas at the city's Marmara shore.
WINDS = {0: .55, 22.5: 1, 45: 1, 67.5: .55, 90: .25, 112.5: .2, 135: .2, 157.5: .3,
         180: .45, 202.5: .85, 225: 1, 247.5: .5, 270: .3, 292.5: .2, 315: .2, 337.5: .35}


def signed(mask, reach_in, reach_out):
    """Signed distance in print pixels to the edge of mask: + inside it, - outside, half a pixel off the centres."""
    inside = distance_from(~mask, reach_in) - .5
    outside = distance_from(mask, reach_out) - .5
    return np.where(mask, inside, -outside).astype(np.float32)


def fetch(land, metres_per_px, bearing):
    """Metres of water upwind of every cell, looking toward a compass bearing, out to FETCH_M. Beyond the map the
    edge row carries on (open sea off the Marmara edge, the strait off the top)."""
    n = land.shape[0]
    dx, dz = np.sin(np.radians(bearing)), -np.cos(np.radians(bearing))
    zz, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    zz, xx = zz.ravel(), xx.ravel()
    flat = land.ravel()
    out = np.full(n * n, FETCH_M, np.float32)
    alive = np.flatnonzero(~flat)
    out[flat] = 0
    for step in range(1, int(FETCH_M / metres_per_px) + 1):
        if not alive.size:
            break
        x = np.clip(np.round(xx[alive] + dx * step), 0, n - 1).astype(np.int32)
        z = np.clip(np.round(zz[alive] + dz * step), 0, n - 1).astype(np.int32)
        hit = land[z, x]
        out[alive[hit]] = step * metres_per_px
        alive = alive[~hit]
    return out.reshape(n, n)


def exposure(solid):
    """0..1, how exposed each cell's water is to the wind's waves (see the module notes)."""
    n = EXPOSURE_SIZE
    land = np.array(Image.fromarray((solid * 255).astype(np.uint8)).resize((n, n), Image.BOX)) > 127
    m = 2 * HALF * KM * 1000 / n
    total, weights = np.zeros((n, n), np.float32), 0
    rose = sorted(WINDS.items())
    for i in range(32):
        bearing = i * 11.25
        # Each wind's weight, read off the sixteen-point rose between its neighbours.
        j = int(bearing // 22.5) % 16
        t = (bearing - rose[j][0]) / 22.5
        weight = rose[j][1] * (1 - t) + rose[(j + 1) % 16][1] * t
        total += weight * np.sqrt(fetch(land, m, bearing) / FETCH_M)
        weights += weight
    e = total / weights
    # Smoothed over the water (a couple of hundred metres, so the rays between directions do not show), and over
    # the land the exposure of the water beside it, so the shore samples it cleanly.
    water = (~land).astype(np.float32)
    e = box_blur(e * water, 4) / np.maximum(box_blur(water, 4), 1e-4)
    filled = box_blur(e * water, 3) / np.maximum(box_blur(water, 3), 1e-4)
    return np.where(land, filled, e)


def read_map():
    """The data build_map.py wrote to istanbul.js (the bridges are what this needs)."""
    with open(os.path.join(OUT_DIR, 'istanbul.js'), encoding='utf-8') as f:
        text = f.read()
    return json.loads(text[text.index('export default') + len('export default'):].strip().rstrip(';'))


def shrink(a, size):
    return np.array(Image.fromarray(a.astype(np.float32), 'F').resize((size, size), Image.BOX), dtype=np.float32)


def main():
    t0 = time.time()
    rgb = np.array(Image.open(os.path.join(OUT_DIR, 'istanbul.webp')).convert('RGB')).astype(np.int16)
    n = rgb.shape[0]
    water = (rgb[..., 2] - rgb[..., 0]) > 6
    del rgb
    # Specks: lone pixels either way are print noise (the ends of dashes, a stray antialiased dot).
    img = Image.fromarray((water * 255).astype(np.uint8))
    water = np.array(img.filter(ImageFilter.MedianFilter(3))) > 127
    print(f'water {water.mean() * 100:.1f}% of the print  {time.time() - t0:.0f} s')

    raw = np.clip(signed(water, RAW_M / FINAL_M + 2, RAW_M / FINAL_M + 2) * FINAL_M, -RAW_M, RAW_M)
    print(f'edge  {time.time() - t0:.0f} s')

    # The shore the waves meet: the land with everything narrower than about 28 m opened away, and along the
    # bridges (which the print draws as wide roads over the water) everything narrower than about 90 m.
    land = Image.fromarray((~water * 255).astype(np.uint8))
    opened = lambda k: np.array(land.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))) > 127
    solid = opened(2 * LEG_PX + 1)
    decks = Image.new('L', (n, n), 0)
    draw = ImageDraw.Draw(decks)
    px = lambda v: (v + HALF) / (2 * HALF) * n
    for bridge in read_map().get('bridges', []):
        (ax, az), (bx, bz) = bridge['a'], bridge['b']
        half = (bridge['width'] * .8 * KM * 1000 + 20) / FINAL_M
        draw.line([(px(ax), px(az)), (px(bx), px(bz))], fill=255, width=int(2 * half))
    decks = np.array(decks) > 127
    solid[decks] = opened(23)[decks]
    shore = np.clip(signed(~solid, SHORE_OUT / FINAL_M + 2, SHORE_IN / FINAL_M + 2) * FINAL_M, -SHORE_IN, SHORE_OUT)
    print(f'shore {time.time() - t0:.0f} s')

    # How far out: on a coarser grid, out to 2 km, then smoothed so it has no ridges down the middle of channels.
    coarse = n // 4
    solid_lo = np.array(Image.fromarray((solid * 255).astype(np.uint8)).resize((coarse, coarse), Image.BOX)) > 127
    m_lo = FINAL_M * n / coarse
    deep = distance_from(solid_lo, int(DEEP_M / m_lo) + 2) * m_lo
    deep = box_blur(box_blur(deep, 2), 2)
    deep = np.array(Image.fromarray(deep, 'F').resize((SIZE, SIZE), Image.BICUBIC), dtype=np.float32)
    print(f'depth {time.time() - t0:.0f} s')

    out = np.zeros((SIZE, SIZE, 3), np.uint8)
    out[..., 0] = np.round((shrink(raw, SIZE) + RAW_M) / (2 * RAW_M) * 255).clip(0, 255)
    out[..., 1] = np.round((shrink(shore, SIZE) + SHORE_IN) / (SHORE_IN + SHORE_OUT) * 255).clip(0, 255)
    out[..., 2] = np.round(np.sqrt(np.clip(deep / DEEP_M, 0, 1)) * 255).clip(0, 255)
    path = os.path.join(OUT_DIR, 'water.png')
    Image.fromarray(out, 'RGB').save(path, optimize=True)
    print(f'wrote {path}: {SIZE} px, {os.path.getsize(path) // 1024} KB  {time.time() - t0:.0f} s')

    e = exposure(solid)
    path = os.path.join(OUT_DIR, 'water-exposure.png')
    Image.fromarray(np.round(np.clip(e, 0, 1) * 255).astype(np.uint8), 'L').save(path, optimize=True)
    print(f'wrote {path}: {EXPOSURE_SIZE} px, {os.path.getsize(path) // 1024} KB  {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
