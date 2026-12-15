// The ground under the printed map: Istanbul's hills and valleys, drawn at RELIEF of their true height, for the
// board's raised map (scene.js) and everything that stands on it (city.js, the decks, the dice).
// tools/map/build_terrain.py bakes the heights into assets/map/terrain.png from a radar survey (SRTM, through AWS
// Open Data's Terrain Tiles): the land rises from 0 at the print's shore, the card decks lie on level ground, and
// toward the map's border and title the ground comes down to the board's face. The sea (water.js) lies at SEA,
// the shore at the same height, so the water meets the land where the print's shoreline is.
//
// The ground is a grid of SEGMENTS squares a side over the map, each cut in two triangles, and groundAt() reads
// it triangle by triangle exactly as the raised map's mesh draws it, so whatever stands on the ground (a road's
// edge, a house, a die) sits on the surface that is on screen and never in it. setRelief(false) lays the map
// flat (a setting, for slower devices): the ground is then the board's face everywhere.
import * as THREE from 'three/webgpu';
import MAP from './assets/map/istanbul.js?v=20261213-24';

// Heights are drawn at 1 / 2.5 of their true size, as the ferries and landmarks are drawn at 2.5 times theirs.
export const RELIEF = 1 / 2.5;
const TOP = .1;
// The board's face (the printed sheet) and the sea's surface (water.js), in board units.
export const FACE = TOP + .0006, SEA = TOP + .003;
const HALF = MAP.frame.half, METRE = 1 / (MAP.frame.km * 1000);
// The grid: about 32 m a square, 47 m on phones and tablets.
export const SEGMENTS = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 256 : 384;
const STEP = 2 * HALF / SEGMENTS, ROW = SEGMENTS + 1;
// terrain.png: (red * 256 + green) / 100 - 10 is the ground's true height in metres; -5 is the water.
const WATER_M = 5;

let grid = null, on = true;
// Resolves to true once the relief is here, false if it could not be loaded (the map then lies flat).
export const terrainReady = typeof fetch === 'undefined' || typeof createImageBitmap === 'undefined' ? Promise.resolve(false)
  : fetch(new URL('./assets/map/terrain.png?v=20261213-24', import.meta.url).href)
    .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.blob(); })
    // Decoded as stored: the bytes are numbers, not colours.
    .then(blob => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
    .then(bitmap => {
      const n = bitmap.width, canvas = document.createElement('canvas'); canvas.width = canvas.height = n;
      const c = canvas.getContext('2d', { willReadFrequently: true }); c.drawImage(bitmap, 0, 0); bitmap.close?.();
      const data = c.getImageData(0, 0, n, n).data, shore = SEA - FACE, heights = new Float32Array(n * n);
      // Above the board's face: the land from the sea's surface up, the water down to the face.
      for (let i = 0; i < n * n; i++) {
        const metres = (data[i * 4] * 256 + data[i * 4 + 1]) / 100 - 10;
        heights[i] = metres >= 0 ? shore + metres * RELIEF * METRE : shore * Math.max(0, 1 + metres / WATER_M);
      }
      // The grid's corners, read off the picture between its pixels.
      grid = new Float32Array(ROW * ROW);
      for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) {
        const fx = Math.min(n - 1.001, Math.max(0, i / SEGMENTS * n - .5)), fz = Math.min(n - 1.001, Math.max(0, j / SEGMENTS * n - .5));
        const x = Math.floor(fx), z = Math.floor(fz), u = fx - x, v = fz - z, k = z * n + x;
        grid[j * ROW + i] = (heights[k] * (1 - u) + heights[k + 1] * u) * (1 - v) + (heights[k + n] * (1 - u) + heights[k + n + 1] * u) * v;
      }
      return true;
    })
    .catch(error => { console.warn('The relief could not be loaded; the map lies flat.', error); return false; });

// The map raised (true) or laid flat; whether it is raised now.
export function setRelief(value) { on = Boolean(value); }
export const reliefShown = () => on && Boolean(grid);

// How far the ground stands above the board's face at a point, in board units (0 off the map): the grid square's
// two triangles, split along the diagonal from its south-west corner to its north-east, as the mesh draws them.
function lift(x, z) {
  if (!on || !grid || Math.abs(x) >= HALF || Math.abs(z) >= HALF) return 0;
  const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP, i = Math.min(SEGMENTS - 1, Math.floor(fx)), j = Math.min(SEGMENTS - 1, Math.floor(fz));
  const u = fx - i, v = fz - j, k = j * ROW + i, a = grid[k], d = grid[k + 1], b = grid[k + ROW], c = grid[k + ROW + 1];
  return u + v <= 1 ? a + (d - a) * u + (b - a) * v : c + (b - c) * (1 - u) + (d - c) * (1 - v);
}
// The ground's height at a point (world y).
export const groundAt = (x, z) => FACE + lift(x, z);
// The lowest ground under a footprint of radius r, so what stands on a slope does not float on its downhill side.
export function groundUnder(x, z, r) {
  let low = lift(x, z);
  if (r > 0) for (let i = 0; i < 8; i++) low = Math.min(low, lift(x + Math.cos(i * Math.PI / 4) * r, z + Math.sin(i * Math.PI / 4) * r));
  return FACE + low;
}
// The ground's upward normal at a point.
export function normalAt(x, z, out = new THREE.Vector3()) {
  const d = STEP / 2;
  return out.set(lift(x - d, z) - lift(x + d, z), 2 * d, lift(x, z - d) - lift(x, z + d)).normalize();
}

// The raised map: the grid lifted to the ground, its texture coordinates those of the board's printed face (a
// square of side face, centred), so the print lies on it in register. Null while the map lies flat.
export function reliefGeometry(face) {
  if (!reliefShown()) return null;
  const geometry = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  // PlaneGeometry lays its vertices row by row from the north-west corner, as the grid is stored.
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    position.setY(i, FACE + grid[i]);
    uv.setXY(i, (x + face / 2) / face, (face / 2 - z) / face);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
