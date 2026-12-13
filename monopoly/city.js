// The middle of the Istanbul Exchange board: a map of the city printed from OpenStreetMap data, with its sea,
// strait and Golden Horn as moving water at their true scale (water.js), and a small 3D city standing on it. The
// map's frame runs from Eyüp and the end of the Golden Horn on the left to Çamlıca hill on the right, and from
// Şişli and the 15 July bridge at the top to Moda and the Sea of Marmara at the bottom; one board unit is 1.35 km.
// tools/map/build_map.py makes assets/map/istanbul.webp (the print: land use, parks, cemeteries, every building
// footprint, streets, railways and the sea), assets/map/istanbul.js (the shoreline, the landmarks, the bridges,
// the ferry lines between real piers, the properties' real places and the labels) and assets/map/city.bin (every
// building, tree, mosque and church of the 3D city, on the real blocks, parks and cemeteries);
// tools/map/build_water.py measures the print's water into assets/map/water.png. The map is raised into the
// city's hills at RELIEF of their true height (terrain.js, from tools/map/build_terrain.py), and everything here
// stands on that ground: the buildings, the roads and railways (which climb to the big bridges' decks), the
// bridges themselves drawn at the same RELIEF. The models come from assets/models/city.glb
// (tools/build_city.py). The lettering is drawn here, in the board's own fonts. The dice roll in ARENA, the
// middle of the map; the buildings there duck under them as they pass.
import * as THREE from 'three/webgpu';
import { texture as tslTexture, uv, positionWorld } from 'three/tsl';
import { model, modelMeshes } from './models.js?v=20261213-12';
import { BOARD } from './board.js?v=20261213-12';
import MAP from './assets/map/istanbul.js?v=20261213-12';
import { terrainReady, groundAt, groundUnder, reliefShown, RELIEF, SEA } from './terrain.js?v=20261213-12';
import { buildWater } from './water.js?v=20261213-12';

const PI = Math.PI, TOP = .1, INNER = MAP.frame.half, EDGE = INNER - .085;
export const ARENA = Object.freeze({ x: .5, z: .6, r: 2.6 });
// The card decks lie in dashed outlines along the diagonal (see scene.js), the title in a cartouche at the top
// left, the compass at the top right.
const DECKS = [[-2.75, -2.75], [2.75, 2.75]];
const CARTOUCHE = { x0: -EDGE, z0: -EDGE, x1: 1.0, z1: -3.6 };
const COMPASS = { x: 3.78, z: -3.78, r: .48 };
const SERIF = "Fraunces, Georgia, 'Times New Roman', serif", CONDENSED = "'Barlow Condensed', 'Arial Narrow', sans-serif";
/** The fonts the map is lettered in, for the scene to load before it prints the board. */
export const MAP_FONTS = [`italic 600 40px ${SERIF}`, `600 40px ${CONDENSED}`, `500 40px ${CONDENSED}`];

// The printed map, fetched as soon as the game loads, and the ground under it (terrain.js). mapReady resolves to
// the image once both are here, or to null if the print cannot be loaded, in which case the board prints a plain
// map from the shoreline data.
let art = null;
const printReady = typeof Image === 'undefined' ? Promise.resolve(null) : new Promise(resolve => {
  const image = new Image();
  image.decoding = 'async';
  image.onload = () => { art = image; resolve(image); };
  image.onerror = () => { console.warn('The printed map could not be loaded; the board prints a plain one.'); resolve(null); };
  image.src = new URL('./assets/map/istanbul.webp?v=20261213-12', import.meta.url).href;
});
export const mapReady = Promise.all([printReady, terrainReady]).then(([image]) => image);

// A small seeded generator, so the city is the same on every device and in every game.
function seeded(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const pairs = flat => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out; };
const LAND = MAP.land.map(pairs), LAKES = MAP.lakes.map(pairs);
const LANDMARKS = MAP.landmarks;
// Degrees to board units, for the graticule and the scale bar.
const KM_PER_DEGREE = 6371.0088 * PI / 180;
const xOfLon = lon => (lon - MAP.frame.lon) * KM_PER_DEGREE * Math.cos(MAP.frame.lat * PI / 180) / MAP.frame.km;
const zOfLat = lat => -(lat - MAP.frame.lat) * KM_PER_DEGREE / MAP.frame.km;

// Boxes of the lettering printed on the map ([x0, z0, x1, z1]), so buildings do not stand on the words.
const printed = [];

// Inside a deck's dashed outline (a card 1.9 by 1.2, turned 45°), with a margin.
function onDeck(x, z, pad) {
  return DECKS.some(([dx, dz]) => {
    const u = (x - dx + z - dz) / Math.SQRT2, v = (x - dx - (z - dz)) / Math.SQRT2;
    return Math.abs(u) < 1.17 + pad && Math.abs(v) < .8 + pad;
  });
}
const inCartouche = (x, z, pad = 0) => x < CARTOUCHE.x1 + pad && z < CARTOUCHE.z1 + pad;
// ---- The print. ----

// Lettering styles: size and letter spacing in board units.
const STYLE = {
  sea: { font: s => `italic 600 ${s}px ${SERIF}`, size: .19, spacing: .07, fill: 'rgba(255,255,255,.94)', glow: 'rgba(20,70,100,.45)' },
  'sea-tr': { font: s => `italic 600 ${s}px ${SERIF}`, size: .075, spacing: .012, fill: 'rgba(232,246,248,.82)', glow: 'rgba(20,70,100,.35)' },
  district: { font: s => `600 ${s}px ${CONDENSED}`, size: .17, spacing: .085, fill: 'rgba(36,33,28,.6)', halo: 'rgba(237,228,203,.82)' },
  quarter: { font: s => `500 ${s}px ${CONDENSED}`, size: .072, spacing: .012, fill: 'rgba(36,33,28,.82)', halo: 'rgba(237,228,203,.85)' },
  park: { font: s => `italic 600 ${s}px ${SERIF}`, size: .062, spacing: .004, fill: '#3e5a31', halo: 'rgba(222,232,196,.85)' },
  hill: { font: s => `500 ${s}px 'IBM Plex Mono', monospace`, size: .05, spacing: .004, fill: 'rgba(36,33,28,.75)', halo: 'rgba(237,228,203,.85)' },
  property: { font: s => `600 ${s}px ${CONDENSED}`, size: .078, spacing: .01, fill: '#24211c', halo: 'rgba(244,238,222,.92)' },
};
// The size of the sea names that run along a channel.
const PATH_SIZE = { BOSPHORUS: .15, 'GOLDEN HORN': .08 }, PATH_SPACING = { 'GOLDEN HORN': .012 };

/** Print the map on the board's canvas. k is pixels per board unit, half is half the canvas's width in board
 *  units. A copy (the framed map on the wall) leaves the board's own lettering alone: the list of names it has
 *  printed and the clear sheet the water shows. */
export function paintMap(c, k, half, { sans, mono, ink, red, copy = false }) {
  const X = v => (v + half) * k;
  const overlaps = (box, list) => list.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
  const board = copy ? printed.slice() : null;
  printed.length = 0;
  c.save();
  c.beginPath(); c.rect(X(-EDGE), X(-EDGE), 2 * EDGE * k, 2 * EDGE * k); c.clip();
  if (art) { c.imageSmoothingQuality = 'high'; c.drawImage(art, X(-INNER), X(-INNER), 2 * INNER * k, 2 * INNER * k); }
  else plainMap(c, X, k);
  // The water lies over the print, so everything lettered from here on is drawn twice: on the board, and on a
  // clear sheet of the printed square that the water shows on top of itself (the sea's names, the piers, the
  // scale bar, and the bits of other names that reach out over the water).
  if (typeof document !== 'undefined' && !copy) {
    letters = document.createElement('canvas'); letters.width = letters.height = Math.round(2 * EDGE * k);
    const sheet = letters.getContext('2d'); sheet.setTransform(1, 0, 0, 1, -X(-EDGE), -X(-EDGE));
    c = mirror(c, sheet);
  }

  // Lettering: one word, set straight or along a curve, with a halo so it reads over the print.
  const setFont = (style, size) => { c.font = style.font(size * k); };
  const measure = (text, style, size, spacing) => { setFont(style, size); return c.measureText(text).width / k + spacing * Math.max(0, [...text].length - 1); };
  const word = (text, x, z, style, { size = style.size, spacing = style.spacing, angle = 0, align = 'center', record = true } = {}) => {
    const width = measure(text, style, size, spacing);
    c.save(); c.translate(X(x), X(z)); c.rotate(angle); c.textAlign = 'left'; c.textBaseline = 'middle';
    c.letterSpacing = `${spacing * k}px`; c.lineJoin = 'round';
    const left = align === 'center' ? -width / 2 : align === 'right' ? -width : 0;
    if (style.halo) { c.strokeStyle = style.halo; c.lineWidth = size * k * .32; c.strokeText(text, left * k, 0); }
    if (style.glow) { c.shadowColor = style.glow; c.shadowBlur = size * k * .5; }
    c.fillStyle = style.fill; c.fillText(text, left * k, 0);
    c.restore(); c.letterSpacing = '0px';
    const box = [x + left, z - size * .6, x + left + width, z + size * .6];
    if (record) printed.push(box);
    return box;
  };
  const along = (text, path, style, size) => {
    // Text along a smooth curve through the path, centred on it and reading left to right.
    let line = sample(path.map(([x, z]) => [X(x), X(z)]), 80);
    if (line[0][0] > line[line.length - 1][0]) line = line.reverse();
    const lengths = [0];
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const at = s => {
      let i = 1; while (i < line.length - 1 && lengths[i] < s) i++;
      const t = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1), [ax, ay] = line[i - 1], [bx, by] = line[i];
      return [ax + (bx - ax) * t, ay + (by - ay) * t, Math.atan2(by - ay, bx - ax)];
    };
    setFont(style, size);
    const glyphs = [...text], gap = (PATH_SPACING[text] ?? style.spacing * size / style.size) * k, widths = glyphs.map(g => c.measureText(g).width);
    let s = (lengths[lengths.length - 1] - (widths.reduce((a, b) => a + b, 0) + gap * (glyphs.length - 1))) / 2;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = style.fill;
    if (style.glow) { c.shadowColor = style.glow; c.shadowBlur = size * k * .5; }
    glyphs.forEach((glyph, i) => {
      const [x, y, angle] = at(s + widths[i] / 2);
      c.save(); c.translate(x, y); c.rotate(angle); c.fillText(glyph, 0, 0); c.restore();
      s += widths[i] + gap;
    });
    c.restore();
  };

  // Ferry piers: a small navy square where the lines call.
  const piers = new Map();
  for (const line of MAP.ferries) line.stops.forEach((index, i) => piers.set(line.piers[i], line.points[index]));
  for (const [x, z] of piers.values()) {
    c.save(); c.translate(X(x), X(z)); c.rotate(PI / 4);
    c.fillStyle = '#f7f2e4'; c.fillRect(-.034 * k, -.034 * k, .068 * k, .068 * k);
    c.fillStyle = '#1f3d5a'; c.fillRect(-.022 * k, -.022 * k, .044 * k, .044 * k);
    c.restore();
  }

  // The sea names.
  for (const label of MAP.labels) {
    if (label.kind !== 'sea' && label.kind !== 'sea-tr') continue;
    const style = STYLE[label.kind];
    if (label.path) along(label.t, label.path, style, label.kind === 'sea' ? PATH_SIZE[label.t] || style.size : style.size * (PATH_SIZE[label.t] ? .8 : .85));
    else word(label.t, label.x, label.z, style, { record: false });
  }

  // The board's properties at their real places: a dot in the group's colour and the name as on the board.
  const marks = [];
  const markers = MAP.properties.map(p => ({ ...p, space: BOARD[p.space] })).filter(p => p.space);
  for (const p of markers) marks.push([p.x - .07, p.z - .07, p.x + .07, p.z + .07]);
  const placed = [];
  for (const p of markers) {
    const style = STYLE.property, name = p.space.name.toLocaleUpperCase('en'), width = measure(name, style, style.size, style.spacing), h = style.size * 1.1;
    const tries = [[.08, 0, 'left'], [-.08, 0, 'right'], [0, -.1, 'center'], [0, .1, 'center'], [.07, -.08, 'left'], [-.07, -.08, 'right'], [.07, .08, 'left'], [-.07, .08, 'right'], [.16, 0, 'left'], [-.16, 0, 'right'], [0, -.2, 'center'], [0, .2, 'center']];
    let pick = null;
    for (const [dx, dz, align] of tries) {
      const x0 = align === 'left' ? p.x + dx : align === 'right' ? p.x + dx - width : p.x + dx - width / 2;
      const box = [x0 - .01, p.z + dz - h / 2, x0 + width + .01, p.z + dz + h / 2];
      if (Math.abs(box[0]) > EDGE - .05 || Math.abs(box[2]) > EDGE - .05 || overlaps(box, placed) || overlaps(box, marks.filter(m => m[0] !== p.x - .07 || m[1] !== p.z - .07)) || inCartouche(box[2], box[3])) continue;
      pick = { dx, dz, align, box }; break;
    }
    pick ||= { dx: .08, dz: 0, align: 'left', box: [p.x + .08, p.z - h / 2, p.x + .08 + width, p.z + h / 2] };
    placed.push(pick.box);
    p.label = { name, ...pick };
  }
  for (const p of markers) {
    const { name, dx, dz, align } = p.label;
    word(name, p.x + dx, p.z + dz, STYLE.property, { align });
  }
  for (const p of markers) {
    c.beginPath(); c.arc(X(p.x), X(p.z), .052 * k, 0, PI * 2);
    c.fillStyle = '#fbf7ec'; c.fill(); c.lineWidth = .007 * k; c.strokeStyle = ink; c.stroke();
    c.beginPath(); c.arc(X(p.x), X(p.z), .036 * k, 0, PI * 2); c.fillStyle = p.space.color; c.fill();
    printed.push([p.x - .06, p.z - .06, p.x + .06, p.z + .06]);
  }
  // The Bosphorus villages beyond the top of the map, stacked in the strait under an arrow pointing up it.
  if (MAP.offmap.length) {
    const z0 = -EDGE + .16;
    let best = [2.6, 2.6], start = null;
    for (let x = 1; x <= EDGE; x += .01) {
      const wet = !onLand(x, z0 + .2);
      if (wet && start === null) start = x;
      if ((!wet || x + .01 > EDGE) && start !== null) { if (x - start > best[1] - best[0]) best = [start, x]; start = null; }
    }
    const x = (best[0] + best[1]) / 2, style = { ...STYLE.property, fill: 'rgba(255,255,255,.96)', halo: 'rgba(24,82,112,.5)' };
    word('↑', x, z0, { ...style, font: s => `600 ${s}px ${sans}` }, { size: .1 });
    MAP.offmap.forEach((p, i) => {
      const z = z0 + .13 + i * .11, box = word(BOARD[p.space].name.toLocaleUpperCase('en'), x + .03, z, style);
      c.beginPath(); c.arc(X(box[0] - .045), X(z), .028 * k, 0, PI * 2); c.fillStyle = BOARD[p.space].color; c.fill();
      c.lineWidth = .008 * k; c.strokeStyle = '#fbf7ec'; c.stroke();
    });
  }

  // Districts, then quarters, parks and the hill where there is room.
  for (const label of MAP.labels) {
    if (label.kind !== 'district') continue;
    // Kept inside the frame.
    const reach = measure(label.t, STYLE.district, STYLE.district.size, STYLE.district.spacing) / 2 + .1;
    word(label.t, Math.max(-EDGE + reach, Math.min(EDGE - reach, label.x)), label.z, STYLE.district);
  }
  for (const label of MAP.labels) {
    if (!['quarter', 'park', 'hill'].includes(label.kind)) continue;
    const style = STYLE[label.kind], width = measure(label.t, style, style.size, style.spacing);
    const box = [label.x - width / 2, label.z - style.size * .6, label.x + width / 2, label.z + style.size * .6];
    if (!overlaps(box, printed)) word(label.t, label.x, label.z, style);
  }

  // A scale bar on the sea, bottom left: two kilometres in half-kilometre steps.
  {
    const x0 = -4.18, z0 = 4.12, step = .5 / MAP.frame.km, bar = .028;
    c.save();
    for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? 'rgba(255,255,255,.9)' : 'rgba(24,52,72,.85)'; c.fillRect(X(x0 + i * step), X(z0), step * k, bar * k); }
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = .006 * k; c.strokeRect(X(x0), X(z0), 4 * step * k, bar * k);
    c.restore();
    for (const [i, text] of [[0, '0'], [2, '1'], [4, '2 km']]) word(text, x0 + i * step, z0 - .07, { ...STYLE.hill, fill: 'rgba(255,255,255,.92)', halo: null, size: .055 }, { align: i === 4 ? 'left' : 'center', record: false });
    word('Map data © OpenStreetMap contributors · © OpenMapTiles', x0, z0 + .13, { ...STYLE.hill, fill: 'rgba(255,255,255,.8)', halo: null, size: .04 }, { align: 'left', record: false });
  }

  // The title, in a cartouche at the top left.
  {
    const { x0, z0, x1, z1 } = CARTOUCHE;
    c.save();
    c.fillStyle = 'rgba(240,233,214,.95)'; c.fillRect(X(x0), X(z0), (x1 - x0) * k, (z1 - z0) * k);
    c.strokeStyle = ink; c.lineWidth = .012 * k; c.strokeRect(X(x0 + .05), X(z0 + .05), (x1 - x0 - .1) * k, (z1 - z0 - .1) * k);
    c.lineWidth = .005 * k; c.strokeRect(X(x0 + .075), X(z0 + .075), (x1 - x0 - .15) * k, (z1 - z0 - .15) * k);
    c.restore();
    const title = { font: s => `700 ${s}px ${sans}`, fill: red, spacing: 0 };
    const first = measure('ISTANBUL', title, .34, 0);
    word('ISTANBUL', -4.2, -4.13, title, { size: .34, align: 'left', record: false });
    word('EXCHANGE', -4.2 + first + .13, -4.2, { font: s => `600 ${s}px ${sans}`, fill: ink }, { size: .17, spacing: .075, align: 'left', record: false });
    word('FORTUNES CHANGE · THE CITY REMAINS', -4.2 + first + .13, -4.03, { font: s => `500 ${s}px ${mono}`, fill: 'rgba(36,33,28,.72)' }, { size: .056, spacing: .004, align: 'left', record: false });
    word('41°01′ N · 29°00′ E', -4.2, -3.81, { font: s => `500 ${s}px ${mono}`, fill: 'rgba(36,33,28,.7)' }, { size: .05, spacing: .006, align: 'left', record: false });
    word('ONE BOARD UNIT = 1.35 KM', 0.86, -3.81, { font: s => `500 ${s}px ${mono}`, fill: 'rgba(36,33,28,.7)' }, { size: .05, spacing: .006, align: 'right', record: false });
  }

  // A compass rose on a paper disc, top right: sixteen points, north in red.
  {
    const { x, z, r } = COMPASS;
    c.save(); c.translate(X(x), X(z));
    c.beginPath(); c.arc(0, 0, r * k, 0, PI * 2); c.fillStyle = 'rgba(240,233,214,.9)'; c.fill();
    c.strokeStyle = ink; c.lineWidth = .008 * k; c.stroke();
    c.beginPath(); c.arc(0, 0, r * .8 * k, 0, PI * 2); c.lineWidth = .004 * k; c.stroke();
    for (let i = 0; i < 72; i++) { const a = i * PI / 36, inner = r * (i % 2 ? .85 : .82); c.beginPath(); c.moveTo(Math.sin(a) * inner * k, -Math.cos(a) * inner * k); c.lineTo(Math.sin(a) * r * .8 * k, -Math.cos(a) * r * .8 * k); c.lineWidth = .003 * k; c.stroke(); }
    const point = (a, length, width, fill, left) => {
      c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(a) * length * k, -Math.cos(a) * length * k);
      c.lineTo(Math.sin(a + (left ? -1 : 1) * PI / 2) * width * k, -Math.cos(a + (left ? -1 : 1) * PI / 2) * width * k); c.closePath();
      c.fillStyle = fill; c.fill(); c.lineWidth = .003 * k; c.strokeStyle = ink; c.stroke();
    };
    for (let i = 0; i < 16; i++) {
      const a = i * PI / 8, length = r * (i % 4 === 0 ? .78 : i % 2 === 0 ? .55 : .36), width = r * (i % 4 === 0 ? .1 : .07);
      if (i % 4 !== 0) { point(a, length, width, '#f4eedc', true); point(a, length, width, '#8c8270', false); }
    }
    for (let i = 0; i < 4; i++) { const a = i * PI / 2; point(a, r * .78, r * .11, i ? '#f4eedc' : '#e9d7cf', true); point(a, r * .78, r * .11, i ? ink : red, false); }
    c.beginPath(); c.arc(0, 0, r * .05 * k, 0, PI * 2); c.fillStyle = ink; c.fill();
    c.fillStyle = red; c.font = `700 ${r * .3 * k}px ${sans}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', 0, -r * .92 * k + r * .02 * k);
    c.restore();
  }
  c.restore();

  // The neatline: the band round the map in alternating ink and paper, a step for every half minute of latitude
  // and longitude, with the whole minutes lettered just inside.
  {
    const a = EDGE + .012, b = INNER - .015, minute = 1 / 60, F = MAP.frame;
    const lonAt = x => F.lon + x / xOfLon(F.lon + 1) * 1, latAt = z => F.lat + z / zOfLat(F.lat + 1);
    c.save(); c.fillStyle = ink;
    const lon0 = Math.ceil(lonAt(-EDGE) / (minute / 2)) * (minute / 2), lat0 = Math.ceil(latAt(EDGE) / (minute / 2)) * (minute / 2);
    let n = Math.round(lon0 / (minute / 2));
    for (let lon = lon0 - minute / 2; lon < lonAt(EDGE); lon += minute / 2, n++) {
      if (n % 2) continue;
      const u0 = Math.max(-EDGE, xOfLon(lon)), u1 = Math.min(EDGE, xOfLon(lon + minute / 2));
      if (u1 <= u0) continue;
      c.fillRect(X(u0), X(-b), (u1 - u0) * k, (b - a) * k); c.fillRect(X(u0), X(a), (u1 - u0) * k, (b - a) * k);
    }
    n = Math.round(lat0 / (minute / 2));
    for (let lat = lat0 - minute / 2; lat < latAt(-EDGE); lat += minute / 2, n++) {
      if (n % 2) continue;
      const v0 = Math.max(-EDGE, zOfLat(lat + minute / 2)), v1 = Math.min(EDGE, zOfLat(lat));
      if (v1 <= v0) continue;
      c.fillRect(X(-b), X(v0), (b - a) * k, (v1 - v0) * k); c.fillRect(X(a), X(v0), (b - a) * k, (v1 - v0) * k);
    }
    // Solid corners, and hairlines along both sides of the band.
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.fillRect(X(sx < 0 ? -b : a), X(sz < 0 ? -b : a), (b - a) * k, (b - a) * k);
    c.strokeStyle = ink; c.lineWidth = .006 * k;
    for (const r of [a, b]) c.strokeRect(X(-r), X(-r), 2 * r * k, 2 * r * k);
    c.restore();
    const deg = value => { const d = Math.floor(value + 1e-9), m = Math.round((value - d) * 60); return `${d}°${String(m).padStart(2, '0')}′`; };
    const tick = { font: s => `500 ${s}px ${mono}`, fill: 'rgba(36,33,28,.8)', halo: 'rgba(240,233,214,.85)' };
    for (let lon = Math.ceil(lonAt(-EDGE) * 60 / 2) * 2 / 60; lon < lonAt(EDGE); lon += 2 / 60) {
      const x = xOfLon(lon);
      if (Math.abs(x) < EDGE - .25 && !(x < CARTOUCHE.x1 + .2)) word(deg(lon) + 'E', x, -EDGE + .07, tick, { size: .042, spacing: .003, record: false });
    }
    for (let lat = Math.ceil(latAt(EDGE) * 60 / 2) * 2 / 60; lat < latAt(-EDGE); lat += 2 / 60) {
      const z = zOfLat(lat);
      if (Math.abs(z) < EDGE - .3 && z > COMPASS.z + COMPASS.r + .08) word(deg(lat) + 'N', EDGE - .07, z, tick, { size: .042, spacing: .003, align: 'right', record: false });
    }
  }
  if (board) { printed.length = 0; printed.push(...board); }
}

/** The half width of the printed map, neatline and all, in board units. */
export const MAP_HALF = INNER;

// The lettering sheet over the water (see paintMap), and a 2D context that draws on two canvases at once: every
// call and setting goes to both, and measurements come from the first.
let letters = null;
function mirror(a, b) {
  return new Proxy(a, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return (...args) => { if (key !== 'measureText') b[key](...args); return value.apply(target, args); };
    },
    set(target, key, value) { target[key] = value; b[key] = value; return true; },
  });
}

// A plain map from the shoreline alone, for when the printed one cannot be loaded.
function plainMap(c, X, k) {
  c.fillStyle = '#2f7fa3'; c.fillRect(X(-INNER), X(-INNER), 2 * INNER * k, 2 * INNER * k);
  c.fillStyle = '#ebe0c3';
  c.beginPath();
  for (const ring of LAND) ring.forEach(([x, z], i) => i ? c.lineTo(X(x), X(z)) : c.moveTo(X(x), X(z)));
  c.fill('evenodd');
  c.fillStyle = '#2f7fa3';
  for (const ring of LAKES) { c.beginPath(); ring.forEach(([x, z], i) => i ? c.lineTo(X(x), X(z)) : c.moveTo(X(x), X(z))); c.fill(); }
}

// Whether a point of the board is on land (inside the shoreline and outside the lakes).
function onLand(x, z) {
  const inside = ring => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit; } return hit; };
  return LAND.reduce((n, ring) => n + inside(ring), 0) % 2 === 1 && !LAKES.some(inside);
}

// A smooth curve through the points (Catmull-Rom), as a list of [x, z].
function sample(points, count = 56) {
  const n = points.length - 1, out = [];
  for (let s = 0; s <= count; s++) {
    const u = s / count * n, i = Math.min(n - 1, Math.floor(u)), t = u - i;
    const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(n, i + 2)];
    const at = k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
    out.push([at(0), at(1)]);
  }
  return out;
}

// ---- The 3D city. ----

// Landmarks and bridges are modelled in 100 m units (tools/build_city.py). HM is 100 m in board units; landmarks
// stand EXAG times their true size (times their own scale) so they read at the board's size, bridges at their
// real length.
const HM = .1 / MAP.frame.km, EXAG = 2.5;
const CITY = MAP.city || { buildings: 0, trees: 0, worship: 0, buildingModels: [], treeModels: [] };
// A tree's height in board units at scale 1, by model, and the leaf colours each kind is dealt.
const TREE_HEIGHT = { Tree_Plane: .032, Tree_Round: .028, Tree_Pine: .03, Tree_Cypress: .034, Shrub: .012 };
const LEAVES = {
  Tree_Plane: ['#6f9a55', '#7aa25c', '#648f4f'], Tree_Round: ['#5d8a4c', '#6a9450', '#58834a', '#73984f'], Tree_Pine: ['#4d7346', '#557c4a'],
  Tree_Cypress: ['#3f6b45', '#37603f', '#466f48'], Shrub: ['#7a9c58', '#6c8f50'],
};
// Walls come in a few near-whites, so a street is not one colour; tiled roofs in a few terracottas.
const WALLS = ['#ffffff', '#fbf2e4', '#f3ece6', '#fff4e6', '#eef0ec', '#f7e9da'], TILES = ['#ffffff', '#f1e2da', '#ffece2', '#e6d4cb'];
// The city's detail levels (the "City models" setting): everything; the front rows of the streets, half the trees
// and no city shadows; the landmarks, bridges and ferries alone; nothing on the map.
export const CITY_DETAIL = Object.freeze(['full', 'balanced', 'landmarks', 'off']);
export const defaultCityDetail = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'balanced' : 'full');

// Where everything stands (tools/map/city.py writes assets/map/city.bin): little-endian int16 records.
//   buildings: x, z (×2000), width, depth (×8000), yaw (÷π ×32000), height (×8000), model, tier
//   trees:     x, z (×2000), model + 16 × tier, scale (×1000)
//   worship:   x, z (×2000), size (×8000), yaw (÷π ×32000), church (0 mosque, 1 church, 2 synagogue), minarets
// Models index MAP.city.buildingModels and MAP.city.treeModels. Tier 0 is what the balanced city shows.
let placements = null;
function cityPlacements() {
  placements ??= typeof fetch === 'undefined' ? Promise.resolve(null) : fetch(new URL('./assets/map/city.bin?v=20261213-12', import.meta.url).href)
    .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer(); })
    .then(buffer => decodeCity(new DataView(buffer)))
    .catch(error => { console.warn('The city placements could not be loaded; the landmarks stand alone.', error); return null; });
  return placements;
}
function decodeCity(view) {
  if (view.byteLength !== (CITY.buildings * 8 + CITY.trees * 4 + CITY.worship * 6) * 2) throw new Error('city.bin does not match istanbul.js');
  let at = 0;
  const next = () => { const value = view.getInt16(at, true); at += 2; return value; };
  const buildings = [], trees = [], worship = [];
  for (let i = 0; i < CITY.buildings; i++) buildings.push({ x: next() / 2000, z: next() / 2000, w: next() / 8000, d: next() / 8000, yaw: next() / 32000 * PI, h: next() / 8000, model: next(), tier: next() });
  for (let i = 0; i < CITY.trees; i++) { const x = next() / 2000, z = next() / 2000, code = next(); trees.push({ x, z, model: code & 15, tier: code >> 4, scale: next() / 1000 }); }
  for (let i = 0; i < CITY.worship; i++) worship.push({ x: next() / 2000, z: next() / 2000, size: next() / 8000, yaw: next() / 32000 * PI, church: next(), minarets: next() });
  return { buildings, trees, worship };
}
// A steady pseudo-random number for a place, so the city looks the same on every device.
const hash = (x, z, salt = 0) => { const t = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return t - Math.floor(t); };

// The landmarks' models; where the minarets of a grand mosque stand (model units: the hall is centred, the
// courtyard toward +z): two at the courtyard's near corners, four adding its far corners, six adding the hall's
// back corners as at the Blue Mosque. A small mosque's two flank its portico.
const LANDMARK_MODEL = { sophia: 'Sophia', grand: 'Mosque_Grand', small: 'Mosque_Small', keep: 'Keep', galata: 'Galata', maiden: 'Maiden', palace: 'Palace', station: 'Station', tower: 'Broadcast', lighthouse: 'Lighthouse' };
const LANDMARK_HEIGHT = { sophia: .58, grand: .79, small: .43, keep: .46, galata: .72, maiden: .29, palace: .55, station: .45, tower: 3.69, lighthouse: .27 };
const MINARETS = { 2: [[-.33, .33], [.33, .33]], 4: [[-.33, .33], [.33, .33], [-.33, .8], [.33, .8]], 6: [[-.33, -.33], [.33, -.33], [-.33, .33], [.33, .33], [-.33, .8], [.33, .8]] };
const SMALL_MINARETS = [[-.14, .16], [.14, .16]];
// Buildings near a die duck under it: within DUCK of its centre they squash to FLAT of their height while it
// passes and stand up again after. Only what stands in reach of the dice is tracked, in cells CELL wide.
const DUCK = .34, FLAT = .06, CELL = .25;

// ---- Roads, railways and trains (tools/map/transport.py writes assets/map/transport.bin): little-endian int16.
//   chains: type, count, then count × (x ×6500, z ×6500, lift ×1e6)
//   routes: train, count, then count × (x ×6500, z ×6500, lift ×1e6)
// A chain's type is a road class (TRANSPORT.roads; +8 for one carriageway of a divided road) or 16 + a kind of
// railway (TRANSPORT.rails); a route's train indexes TRANSPORT.trains, +8 for a loop the trains go round. Lift is
// how far a bridge or its ramp raises the line above the map.
const TRANSPORT = MAP.transport || null;
let networkData = null;
const settledNetworks = new Map();
// The roads and railways laid on the ground as it is now (terrain.js: raised, or flat), or null without them.
function transportData() {
  networkData ??= !TRANSPORT || typeof fetch === 'undefined' ? Promise.resolve(null) : fetch(new URL('./assets/map/transport.bin?v=20261213-12', import.meta.url).href)
    .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer(); })
    .then(buffer => decodeTransport(new DataView(buffer)))
    .catch(error => { console.warn('The roads and railways could not be loaded; the map shows them printed.', error); return null; });
  return networkData.then(raw => {
    if (!raw) return null;
    const raised = reliefShown();
    if (!settledNetworks.has(raised)) settledNetworks.set(raised, settleNetwork(raw));
    return settledNetworks.get(raised);
  });
}
function decodeTransport(view) {
  let at = 0;
  const next = () => { const value = view.getInt16(at, true); at += 2; return value; };
  const line = count => { const pts = new Float32Array(count * 3); for (let i = 0; i < count * 3; i += 3) { pts[i] = next() / 6500; pts[i + 1] = next() / 6500; pts[i + 2] = next() / 1e6; } return pts; };
  const chains = [], routes = [];
  for (let i = 0; i < TRANSPORT.chains; i++) { const type = next(), count = next(); chains.push({ type, pts: line(count) }); }
  for (let i = 0; i < TRANSPORT.routes; i++) { const code = next(), count = next(); routes.push({ train: TRANSPORT.trains[code & 7], loop: Boolean(code & 8), pts: line(count) }); }
  if (at !== view.byteLength) throw new Error('transport.bin does not match istanbul.js');
  return { chains, routes };
}
// Where a line's point lies, to the precision transport.bin stores it: the same spot in every line that meets there.
const spot = (pts, k) => `${Math.round(pts[k * 3] * 6500)},${Math.round(pts[k * 3 + 1] * 6500)}`;
// transport.py cuts the streets out of the big bridges' rectangles, where the models stand in for the bridges' own
// roads; but a street that only passed under a bridge near its ends was cut too. Each pair of loose ends facing
// each other across a bridge is joined again by a stretch of the wider of the two, under the deck. (Those that went
// onto the bridge are carried on to its deck by settle.)
function rejoin(chains, dead) {
  const joins = [], width = type => TRANSPORT.widths[TRANSPORT.roads[type & 7]] * (type & 8 ? TRANSPORT.oneway : 1);
  for (const deck of bridgeDeck()) {
    const half = deck.width / 2 + .025, loose = [];
    for (const chain of chains) {
      const pts = chain.pts, n = pts.length / 3;
      if (n < 2) continue;
      for (const last of [false, true]) {
        const k = last ? n - 1 : 0, j = last ? n - 2 : 1;
        if (!dead(pts, k)) continue;
        const x = pts[k * 3], z = pts[k * 3 + 1], u = (x - deck.ax) * deck.ux + (z - deck.az) * deck.uz, v = -(x - deck.ax) * deck.uz + (z - deck.az) * deck.ux;
        if (u < -.06 || u > deck.length + .06 || Math.abs(v) > half + .04) continue;
        const hx = x - pts[j * 3], hz = z - pts[j * 3 + 1], hl = Math.hypot(hx, hz) || 1;
        loose.push({ chain, x, z, v, lift: pts[k * 3 + 2], hx: hx / hl, hz: hz / hl });
      }
    }
    const pairs = [];
    for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
      const a = loose[i], b = loose[j], road = a.chain.type < 16;
      if (road !== (b.chain.type < 16) || (!road && a.chain.type !== b.chain.type) || Math.sign(a.v) === Math.sign(b.v)) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d > 2 * half + .08 || (a.hx * dx + a.hz * dz) / d < .5 || -(b.hx * dx + b.hz * dz) / d < .5) continue;
      pairs.push([d, a, b]);
    }
    const used = new Set();
    for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a); used.add(b);
      const type = a.chain.type < 16 && width(b.chain.type) > width(a.chain.type) ? b.chain.type : a.chain.type;
      joins.push({ type, pts: new Float32Array([a.x, a.z, a.lift, b.x, b.z, b.lift]) });
    }
  }
  return joins;
}
// The lines on the ground as it is now. Each chain keeps its lift over the ground beside its points (g); a route,
// which only the trains follow, carries the two added together. Where chains meet, they meet at one height: a
// chain whose end lies lower than another's there climbs to it (as transport.py ramps the bridges' ends). Where
// just two meet, each is given the other's heading, so their ends are cut to one mitre and close without a notch.
function settleNetwork(raw) {
  // A chain's end where no other chain ends is a dead end (the junctions carry on into the next chain).
  const ends = new Map(), count = list => { ends.clear(); for (const { pts } of list) for (const k of [0, pts.length / 3 - 1]) ends.set(spot(pts, k), (ends.get(spot(pts, k)) || 0) + 1); };
  const dead = (pts, k) => (ends.get(spot(pts, k)) || 0) < 2;
  count(raw.chains);
  const all = [...raw.chains, ...rejoin(raw.chains, dead)];
  count(all);
  const chains = all.map(chain => ({ type: chain.type, ...settle(chain.pts, chainBase(chain.type), dead) }));
  const routes = raw.routes.map(route => {
    const { pts, g } = settle(route.pts, route.train === 'tram' || route.train === 'heritage' ? TRAM_BASE : RAIL_BASE, dead);
    for (let k = 0; k < g.length; k++) pts[k * 3 + 2] += g[k];
    return { train: route.train, loop: route.loop, pts };
  });
  // The ends meeting at each spot, roads apart from railways.
  const meets = new Map();
  for (const chain of chains) {
    const n = chain.pts.length / 3;
    if (n < 2) continue;
    for (const last of [false, true]) {
      const key = (chain.type < 16 ? 'r' : 't') + spot(chain.pts, last ? n - 1 : 0);
      if (!meets.has(key)) meets.set(key, []);
      meets.get(key).push({ chain, last });
    }
  }
  // Heights over the board's top, less each line's own base: the classes of road lie a little apart by design.
  const height = ({ chain, last }) => { const k = last ? chain.pts.length / 3 - 1 : 0; return chain.g[k] + chain.pts[k * 3 + 2]; };
  for (let pass = 0; pass < 3; pass++) for (const list of meets.values()) {
    if (list.length < 2) continue;
    const want = Math.max(...list.map(height));
    for (const end of list) {
      const climb = want - height(end);
      if (climb < .00055) continue;
      const { chain, last } = end, pts = chain.pts, n = pts.length / 3, reach = Math.max(.03, climb * 30);
      for (let i = 0, s = 0; i < n && s < reach; i++) {
        const k = last ? n - 1 - i : i, t = 1 - s / reach;
        pts[k * 3 + 2] += climb * t * t * (3 - 2 * t);
        const j = last ? k - 1 : k + 1;
        if (j >= 0 && j < n) s += Math.hypot(pts[j * 3] - pts[k * 3], pts[j * 3 + 1] - pts[k * 3 + 1]);
      }
    }
  }
  // Two ends meeting: each takes the other's heading as the line's heading beyond its end.
  for (const list of meets.values()) {
    if (list.length !== 2) continue;
    const heading = ({ chain, last }) => {
      const pts = chain.pts, n = pts.length / 3, k = last ? n - 1 : 0, j = last ? n - 2 : 1, dx = pts[j * 3] - pts[k * 3], dz = pts[j * 3 + 1] - pts[k * 3 + 1], l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    const [one, two] = list;
    one.chain[one.last ? 'after' : 'before'] = heading(two).map(v => one.last ? v : -v);
    two.chain[two.last ? 'after' : 'before'] = heading(one).map(v => two.last ? v : -v);
  }
  return { chains, routes };
}
const chainBase = type => type < 16 ? ROAD_STYLE[TRANSPORT.roads[type & 7]]?.base ?? 0 : TRANSPORT.rails[type - 16] === 'tram' ? TRAM_BASE : RAIL_BASE;

// ---- The lines on the ground (terrain.js). Each is cut finer, so it follows the hills; where a bridge lifts it,
// it runs level over the dips between the ground at the bridge's feet; and on the approaches to the big bridges
// (MAP.bridges, whose models stand in for their roads) every carriageway heading along the bridge climbs or drops
// to its deck, as the real approach roads do, and those that stop short of the deck are carried on to it.
const SPAN = .012;
// The big bridges' decks and the tops of their towers or pylons, their true heights over the water in metres
// (tools/build_city.py), and how much taller (HEIGHT) and wider (WIDE) than in life the models are built.
const BRIDGE_DECK = { Bridge_July15: 64, Bridge_Galata: 9, Bridge_Ataturk: 8, Bridge_Metro: 13, Bridge_Halic: 22 };
const BRIDGE_TOP = { Bridge_July15: 165, Bridge_Metro: 78 }, MODEL_HEIGHT = 1.6, MODEL_WIDE = 1.8;
const METRE = 1 / (MAP.frame.km * 1000);
// Each big bridge with its deck's height (world y): its true height at RELIEF, or the ground at an end if higher;
// and how far out from each end its approach ramps run (about thirty times the climb).
let bridgeDecks = null, bridgesRaised = null;
function bridgeDeck() {
  if (bridgesRaised !== reliefShown()) bridgesRaised = reliefShown(), bridgeDecks = null;
  bridgeDecks ??= (MAP.bridges || []).map(bridge => {
    const [ax, az] = bridge.a, [bx, bz] = bridge.b, length = Math.hypot(bx - ax, bz - az);
    const y = Math.max(SEA + (BRIDGE_DECK[bridge.model] || 0) * RELIEF * METRE, groundAt(ax, az), groundAt(bx, bz));
    const reach = (x, z) => Math.max(.1, (y - groundAt(x, z)) * 30);
    return { ...bridge, ax, az, ux: (bx - ax) / length, uz: (bz - az) / length, length, y, reach: [reach(ax, az), reach(bx, bz)] };
  });
  return bridgeDecks;
}
// Where a point lies by a bridge: how far out from the end (0 a, 1 b) along its axis, and how far to the side.
function byBridge(deck, end, x, z) {
  const u = (x - deck.ax) * deck.ux + (z - deck.az) * deck.uz, v = -(x - deck.ax) * deck.uz + (z - deck.az) * deck.ux;
  return [end ? u - deck.length : -u, Math.abs(v), v];
}
// Whether a footprint of radius r at a point would stand on a big bridge or its ends.
function underBridge(x, z, r) {
  return bridgeDeck().some(deck => {
    const u = (x - deck.ax) * deck.ux + (z - deck.az) * deck.uz, v = -(x - deck.ax) * deck.uz + (z - deck.az) * deck.ux;
    return u > -.012 - r && u < deck.length + .012 + r && Math.abs(v) < deck.width / 2 + .02 + r;
  });
}
// A bridge's model given the board's heights in place of those it was built with (HEIGHT times the true ones, in
// 100 m units): from the water up to the deck squeezed to the deck's height here, so the roads meet it; over the
// deck its railings and lamps as built; and higher up its towers or pylons stretched, little by little, to stand
// WIDE times their true height. The deck is drawn WIDE wider than in life, so they rise as tall beside it as the
// real ones do beside theirs.
function liftBridge(made, bridge) {
  const deck = BRIDGE_DECK[bridge.model] * MODEL_HEIGHT / 100, low = (bridge.y - SEA) / HM, real = BRIDGE_TOP[bridge.model];
  const rise = real ? (real - BRIDGE_DECK[bridge.model]) * MODEL_HEIGHT / 100 : 1, top = real ? real * MODEL_WIDE / 100 : low + rise;
  // A point r over the deck goes to r + c·r² over the new deck, c set so that the towers' tops land at top.
  const c = Math.max(0, (top - low - rise) / rise ** 2);
  made.traverse(node => {
    if (!node.isMesh) return;
    const geometry = node.geometry = node.geometry.clone(); node.userData.ownGeometry = true;
    const position = geometry.attributes.position, normal = geometry.attributes.normal;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i), r = y - deck, over = r > -1e-5;
      position.setY(i, over ? low + r + c * r * r : y * low / deck);
      // The normals as the stretch turns the faces: steeper where it stretches more.
      if (normal) {
        const slope = over ? 1 + 2 * c * Math.max(0, r) : low / deck, nx = normal.getX(i), ny = normal.getY(i) / slope, nz = normal.getZ(i), l = Math.hypot(nx, ny, nz) || 1;
        normal.setXYZ(i, nx / l, ny / l, nz / l);
      }
    }
    position.needsUpdate = true; if (normal) normal.needsUpdate = true;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  });
}
// A line (x, z, lift) on the ground: its points cut finer and its lifts settled, and g, the ground's height over
// the board's top beside each point. base: how high the line's surface lies over what carries it; dead(pts, k):
// whether the line stops at its point k.
function settle(source, base, dead) {
  const p = [], n = source.length / 3;
  for (let k = 0; k < n; k++) {
    const x = source[k * 3], z = source[k * 3 + 1], h = source[k * 3 + 2];
    if (k) {
      const px = source[k * 3 - 3], pz = source[k * 3 - 2], ph = source[k * 3 - 1], steps = Math.ceil(Math.hypot(x - px, z - pz) / SPAN);
      for (let i = 1; i < steps; i++) p.push(px + (x - px) * i / steps, pz + (z - pz) * i / steps, ph + (h - ph) * i / steps);
    }
    p.push(x, z, h);
  }
  // An end that stops short of a big bridge's deck, heading onto it, is carried on to the deck.
  for (const last of [false, true]) {
    const m = p.length / 3, k = last ? m - 1 : 0, j = last ? m - 2 : 1;
    if (m < 2) break;
    if (!dead(source, last ? n - 1 : 0)) continue;
    const x = p[k * 3], z = p[k * 3 + 1], hx = x - p[j * 3], hz = z - p[j * 3 + 1], hl = Math.hypot(hx, hz) || 1;
    for (const deck of bridgeDeck()) for (const end of [0, 1]) {
      const [out, side, v] = byBridge(deck, end, x, z), onto = (hx * deck.ux + hz * deck.uz) / hl * (end ? -1 : 1);
      // Cut at the bridge's end (just outside it), an end heading at all onto the bridge goes on to the deck (one
      // coming in from the side runs under its end, at the ground); farther out, only one heading straight along it.
      if (out < -.01 || out > .15 || side > deck.width / 2 + .04 || onto < (out < .06 ? .2 : .9)) continue;
      // Onto the deck, never beside it.
      const into = end ? deck.length - .004 : .004, across = Math.max(-deck.width / 2 + .004, Math.min(deck.width / 2 - .004, v));
      const point = [deck.ax + deck.ux * into - deck.uz * across, deck.az + deck.uz * into + deck.ux * across, p[k * 3 + 2]];
      if (last) p.push(...point); else p.unshift(...point);
    }
  }
  const m = p.length / 3, pts = new Float32Array(p), g = new Float32Array(m), s = new Float32Array(m);
  for (let k = 0; k < m; k++) { g[k] = groundAt(pts[k * 3], pts[k * 3 + 1]) - TOP; if (k) s[k] = s[k - 1] + Math.hypot(pts[k * 3] - pts[k * 3 - 3], pts[k * 3 + 1] - pts[k * 3 - 2]); }
  // A bridge's deck runs straight between the ground at its feet where the ground dips below that line.
  for (let k = 0; k < m;) {
    if (pts[k * 3 + 2] <= 0) { k++; continue; }
    let e = k, high = 0;
    while (e < m && pts[e * 3 + 2] > 0) high = Math.max(high, pts[e++ * 3 + 2]);
    const a = Math.max(0, k - 1), b = Math.min(m - 1, e);
    for (let i = k; i < e; i++) {
      const line = g[a] + (g[b] - g[a]) * (s[i] - s[a]) / ((s[b] - s[a]) || 1);
      if (line > g[i]) pts[i * 3 + 2] += (line - g[i]) * pts[i * 3 + 2] / high;
    }
    k = e;
  }
  // Up (or down) to the big bridges' decks: a stretch heading along a bridge, near its axis, meets the deck at its
  // end and eases back to its own height over the approach. Streets that cross the approach keep to the ground.
  for (const deck of bridgeDeck()) for (const end of [0, 1]) {
    const want = deck.y - TOP - base + .0002, reach = deck.reach[end];
    for (let k = 0; k < m; k++) {
      const [out, side] = byBridge(deck, end, pts[k * 3], pts[k * 3 + 1]);
      if (out < -.005 || out > reach || side > deck.width / 2 + .06) continue;
      const kp = Math.max(0, k - 1), kn = Math.min(m - 1, k + 1), tx = pts[kn * 3] - pts[kp * 3], tz = pts[kn * 3 + 1] - pts[kp * 3 + 1];
      if (Math.abs(tx * deck.ux + tz * deck.uz) < .9 * (Math.hypot(tx, tz) || 1)) continue;
      const t = 1 - Math.max(0, out) / reach, w = t * t * (3 - 2 * t), own = g[k] + pts[k * 3 + 2];
      pts[k * 3 + 2] = Math.max(0, own + (want - own) * w - g[k]);
    }
  }
  return { pts, g };
}
// How each class of road is drawn: its deck's height over the map (the higher classes lie over the lower where
// they cross), the depth offset that keeps it clear of what it lies on, the column of the road texture its
// two-way form takes, and how warmly it glows under its lamps at night.
const ROAD_STYLE = {
  motorway: { base: .0019, offset: 10, column: 1, glow: .2 }, trunk: { base: .0018, offset: 9, column: 1, glow: .17 },
  link: { base: .0017, offset: 8, column: 3, glow: .14 }, primary: { base: .0016, offset: 7, column: 1, glow: .12 },
  secondary: { base: .0015, offset: 6, column: 2, glow: .08 }, tertiary: { base: .0014, offset: 5, column: 2, glow: .06 },
};
// Railways: ballast beside the streets, trams on them; a deck is this thick where a bridge lifts a line.
const RAIL_BASE = .0009, TRAM_BASE = .0021, DECK_THICK = .0026, PARAPET = .0008, RAISED = .0006;
// What each detail level draws: the road classes, whether sidings, which roads have lamps, and trains.
const NETWORK = {
  full: { roads: ['motorway', 'trunk', 'link', 'primary', 'secondary', 'tertiary'], sidings: true, lamps: ['motorway', 'trunk', 'primary'] },
  balanced: { roads: ['motorway', 'trunk', 'link', 'primary'], sidings: false, lamps: ['motorway', 'trunk'] },
  landmarks: { roads: ['motorway', 'trunk'], sidings: false, lamps: [] },
};
// The trains: their cars front to back (a reversed car faces backward), model lengths, speed in board units a
// second, and the colour of their stripe.
const TRAINS = {
  commuter: { cars: [['Train_Cab', .22], ['Train_Car', .22], ['Train_Car', .22], ['Train_Cab', .22, true]], speed: .13, stripe: '#c8202f', every: 1.9 },
  metro: { cars: [['Train_Cab', .22], ['Train_Car', .22], ['Train_Cab', .22, true]], speed: .11, stripe: '#2f9e4f', every: 1.2 },
  tram: { cars: [['Tram_Cab', .08], ['Tram_Mid', .06], ['Tram_Mid', .06], ['Tram_Cab', .08, true]], speed: .085, stripe: '#1f5fae', every: 1.4 },
  heritage: { cars: [['Tram_Heritage', .1]], speed: .05, stripe: '#c8202f', every: 1.1 },
};
const LAMP_GAP = .06, ROAD_PERIOD = .016, TRACK_PERIOD = .005, DWELL = 3;

// The road surface, one repeat along the road in four columns across: a divided road's carriageway (three
// lanes), a wide two-way road (two lanes each way, a double centre line), a street (a dashed centre line) and a
// ramp (one lane between edge lines). Asphalt speckled so it is not flat grey.
function roadCanvas() {
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
  const c = canvas.getContext('2d'), rng = seeded(11);
  c.fillStyle = '#41474e'; c.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2600; i++) { c.fillStyle = rng() < .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.08)'; c.fillRect(rng() * 256, rng() * 128, 1 + rng() * 1.5, 1 + rng() * 1.5); }
  const solid = (x, w = 2) => { c.fillStyle = '#e9e6dc'; c.fillRect(x, 0, w, 128); };
  const dashed = (x, w = 2) => { c.fillStyle = '#e9e6dc'; c.fillRect(x, 0, w, 52); };
  solid(6); solid(56); dashed(22); dashed(39);
  solid(70); solid(120); dashed(83); dashed(108); solid(94, 1.5); solid(97.5, 1.5);
  c.globalAlpha = .7; solid(136, 1.5); solid(182.5, 1.5); c.globalAlpha = 1; dashed(159);
  solid(202); solid(244);
  return canvas;
}
// Track, one repeat along it in two columns: ballast with sleepers and two rails; the tram's paved track.
function trackCanvas() {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 64;
  const c = canvas.getContext('2d'), rng = seeded(13);
  c.fillStyle = '#857d72'; c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#9a9894'; c.fillRect(64, 0, 64, 64);
  for (let i = 0; i < 1400; i++) { const x = rng() * 128; c.fillStyle = rng() < .5 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.1)'; c.fillRect(x, rng() * 64, 1 + rng(), 1 + rng()); }
  c.fillStyle = '#4f3f33'; for (let y = 4; y < 64; y += 16) c.fillRect(10, y, 44, 7);
  c.fillStyle = '#7d8086'; c.fillRect(64 + 16, 0, 32, 64);
  for (const x of [20, 41, 64 + 20, 64 + 41]) { c.fillStyle = '#3d4248'; c.fillRect(x, 0, 3, 64); c.fillStyle = '#d6dadf'; c.fillRect(x + .8, 0, 1.4, 64); }
  return canvas;
}
// A strip of geometry built quad by quad.
class Sheet {
  constructor(colors = false) { this.p = []; this.n = []; this.uv = []; this.c = colors ? [] : null; this.i = []; }
  vert(x, y, z, nx, ny, nz, u = 0, v = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); return this.p.length / 3 - 1; }
  // Corners counter-clockwise as seen from the side the face looks out of.
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  face(points, normal) { const [nx, ny, nz] = normal, k = points.map(([x, y, z]) => this.vert(x, y, z, nx, ny, nz)); this.quad(...k); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
  get empty() { return !this.i.length; }
}
// A route measured along its length.
function measure(pts) {
  const n = pts.length / 3, s = new Float32Array(n);
  for (let k = 1; k < n; k++) s[k] = s[k - 1] + Math.hypot(pts[k * 3] - pts[k * 3 - 3], pts[k * 3 + 1] - pts[k * 3 - 2]);
  return { pts, s, length: s[n - 1] };
}
// How much of route a runs within a track's spacing of route b (0 to 1).
function alongside(a, b, reach = .006) {
  const na = a.pts.length / 3, nb = b.pts.length / 3, step = Math.max(1, Math.floor(na / 40));
  let hits = 0, tries = 0;
  for (let i = 0; i < na; i += step) {
    tries++;
    const x = a.pts[i * 3], z = a.pts[i * 3 + 1];
    for (let j = 0; j < nb - 1; j++) {
      const x0 = b.pts[j * 3], z0 = b.pts[j * 3 + 1], dx = b.pts[j * 3 + 3] - x0, dz = b.pts[j * 3 + 4] - z0;
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x0 + dx * t - x, z0 + dz * t - z) < reach) { hits++; break; }
    }
  }
  return hits / tries;
}
// The distance between an end of one route and an end of another (0 its start, 1 its end).
function gapBetween(a, ea, b, eb) {
  const i = ea ? a.pts.length - 3 : 0, j = eb ? b.pts.length - 3 : 0;
  return Math.hypot(a.pts[i] - b.pts[j], a.pts[i + 1] - b.pts[j + 1]);
}

/**
 * Build the 3D city on a BoardScene (table), at the detail table.options.city asks for. Returns the pieces the
 * scene needs: obstacles for the dice, setNight() for the lights, and update() for the moving water, the
 * ferries, the lighthouses and the buildings that duck under the dice (true while any is still moving).
 */
export function buildCity(table) {
  const group = new THREE.Group(); table.scene.add(group);
  const detail = CITY_DETAIL.includes(table.options?.city) ? table.options.city : defaultCityDetail();
  const nights = new Set(), dummy = new THREE.Object3D();
  const own = mesh => { mesh.userData.ownGeometry = mesh.userData.ownMaterial = true; return mesh; };
  // A material that only shines at night: lit windows, lamps, the bridge's cables.
  const glow = (emissive, strength, color = '#4a5560', extra = {}) => { const material = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0, roughness: .5, ...extra }); material.userData.night = strength; material.userData.cityOwn = true; nights.add(material); return material; };
  const windows = glow('#ffcf8a', 1.5, '#55687a'), lamp = glow('#fff1cf', 2.4, '#f2ead8'), cable = glow('#ff6fb0', 1.7, '#aab4bc', { metalness: .4 });
  const lights = [];
  // The models' own materials, except those that light up after dark.
  const swaps = { CityWindow: windows, CityLamp: lamp, BridgeCable: cable };
  const place = (name, parent, extra = {}, position) => {
    const made = model(name, material => extra[material] || swaps[material] || null);
    if (made) { if (position) made.position.set(...position); parent.add(made); }
    return made;
  };
  // Placed at x, z on the ground (y), turned and scaled.
  const at = (x, z, yaw = 0, scale = 1, y = groundAt(x, z)) => { const part = new THREE.Group(); part.position.set(x, y, z); part.rotation.y = yaw; part.scale.setScalar(scale); group.add(part); return part; };
  const matrix = (x, z, yaw, sx, sy, sz, y = groundAt(x, z)) => { dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); return dummy.matrix.clone(); };

  // The water over the printed sea, strait and Golden Horn (water.js).
  const water = buildWater({ half: EDGE, inner: INNER, km: MAP.frame.km, y: SEA, letters, requestFrame: () => table.requestFrame?.() });
  group.add(water.mesh);

  // ---- The ordinary city: every building, tree, mosque and church at its real place, one instanced mesh per
  // model part. All the parts of a model share their instances' matrices and colours.
  const crowds = [], grid = new Map();
  const shadows = detail === 'full';
  const crowd = (name, list, colors) => {
    const parts = modelMeshes(name);
    if (!parts.length || !list.length) return;
    const n = list.length, array = new Float32Array(n * 16), tints = new Float32Array(n * 3), color = new THREE.Color();
    list.forEach((item, i) => { item.matrix.toArray(array, i * 16); color.set(colors[Math.floor(hash(item.x, item.z, 3) * colors.length)]).toArray(tints, i * 3); });
    const matrices = new THREE.InstancedBufferAttribute(array, 16), tint = new THREE.InstancedBufferAttribute(tints, 3);
    const meshes = parts.map(part => {
      const material = part.material;
      if (material.emissiveMap && material.userData.night === undefined) { material.userData.night = 1.25; material.emissiveIntensity = 0; }
      if (material.emissiveMap) nights.add(material);
      const mesh = new THREE.InstancedMesh(part.geometry, material, n);
      mesh.instanceMatrix = matrices; mesh.instanceColor = tint;
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      mesh.computeBoundingSphere(); group.add(mesh);
      return mesh;
    });
    const index = crowds.length;
    crowds.push({ name, meshes, matrices, base: array.slice(), squash: new Float32Array(n).fill(1) });
    // The dice only roll in the arena, so only what stands there can be under one.
    list.forEach((item, i) => {
      if (Math.hypot(item.x - ARENA.x, item.z - ARENA.z) > ARENA.r + DUCK + .3) return;
      const key = `${Math.floor(item.x / CELL)},${Math.floor(item.z / CELL)}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([index, i, item.x, item.z]);
    });
  };
  // Clear of the decks, the title, the compass and (unless words is false) the printed lettering: nothing stands
  // on them.
  const clear = (x, z, pad = .01, words = true) => Math.abs(x) < EDGE - .02 && Math.abs(z) < EDGE - .02 && !onDeck(x, z, pad) && !inCartouche(x, z, pad)
    && Math.hypot(x - COMPASS.x, z - COMPASS.z) > COMPASS.r + pad && (!words || !printed.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad));
  // The roads and railways drawn at this detail, as strips (x0, z0, x1, z1, half width) in a grid of cells, so that
  // nothing is built on them: they are drawn wider than in life, so the houses on a street's real front would
  // stand in the road. onLine(x, z, w, d, yaw): whether a footprint w by d, turned by yaw, reaches onto one.
  const LANE_CELL = .05, lanes = new Map(), drawn = NETWORK[detail];
  const laneKey = (i, j) => i * 100003 + j;
  const layLanes = net => {
    if (!net || !drawn) return;
    for (const chain of net.chains) {
      let half;
      if (chain.type < 16) { const name = TRANSPORT.roads[chain.type & 7]; if (!drawn.roads.includes(name)) continue; half = TRANSPORT.widths[name] * (chain.type & 8 ? TRANSPORT.oneway : 1) / 2; }
      else { const kind = TRANSPORT.rails[chain.type - 16]; if (kind === 'siding' && !drawn.sidings) continue; half = TRANSPORT.widths[kind] / 2; }
      const p = chain.pts;
      for (let k = 0; k + 1 < p.length / 3; k++) {
        const strip = [p[k * 3], p[k * 3 + 1], p[k * 3 + 3], p[k * 3 + 4], half];
        const i0 = Math.floor((Math.min(strip[0], strip[2]) - half) / LANE_CELL), i1 = Math.floor((Math.max(strip[0], strip[2]) + half) / LANE_CELL);
        const j0 = Math.floor((Math.min(strip[1], strip[3]) - half) / LANE_CELL), j1 = Math.floor((Math.max(strip[1], strip[3]) + half) / LANE_CELL);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const key = laneKey(i, j); if (!lanes.has(key)) lanes.set(key, []); lanes.get(key).push(strip); }
      }
    }
  };
  const onLine = (x, z, w, d, yaw) => {
    const r = Math.hypot(w, d) / 2, c = Math.cos(yaw), s = Math.sin(yaw), seen = new Set();
    for (let i = Math.floor((x - r) / LANE_CELL); i <= Math.floor((x + r) / LANE_CELL); i++) for (let j = Math.floor((z - r) / LANE_CELL); j <= Math.floor((z + r) / LANE_CELL); j++) {
      for (const strip of lanes.get(laneKey(i, j)) || []) {
        if (seen.has(strip)) continue;
        seen.add(strip);
        const [x0, z0, x1, z1, half] = strip, dx = x1 - x0, dz = z1 - z0, length = Math.hypot(dx, dz);
        // Too far off to reach: the footprint's round about, and the strip's middle line.
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (length * length || 1)));
        if (Math.hypot(x0 + dx * t - x, z0 + dz * t - z) > r + half) continue;
        const steps = Math.max(1, Math.ceil(length / .002));
        // Along the strip's middle, how far each point lies outside the footprint (in the footprint's own frame).
        for (let n = 0; n <= steps; n++) {
          const rx = x0 + dx * n / steps - x, rz = z0 + dz * n / steps - z, lx = rx * c - rz * s, lz = rx * s + rz * c;
          if (Math.hypot(Math.max(0, Math.abs(lx) - w / 2), Math.max(0, Math.abs(lz) - d / 2)) < half * .9) return true;
        }
      }
    }
    return false;
  };
  const populate = (data, net) => {
    if (!data || !group.parent) return;
    layLanes(net);
    const tier = detail === 'full' ? 1 : 0;
    const byModel = new Map(), add = (name, item) => { if (!byModel.has(name)) byModel.set(name, []); byModel.get(name).push(item); };
    // Each on the lowest ground under its footprint, its foot sunk into the slope above.
    for (const b of data.buildings) if (b.tier <= tier && clear(b.x, b.z) && !underBridge(b.x, b.z, Math.hypot(b.w, b.d) / 2) && !onLine(b.x, b.z, b.w, b.d, b.yaw)) add(CITY.buildingModels[b.model], { x: b.x, z: b.z, matrix: matrix(b.x, b.z, b.yaw, b.w, b.h, b.d, groundUnder(b.x, b.z, Math.hypot(b.w, b.d) / 2)) });
    for (const p of data.worship) {
      if (!clear(p.x, p.z) || underBridge(p.x, p.z, p.size * .6) || onLine(p.x, p.z, p.size, p.size, p.yaw)) continue;
      // Synagogues are stone buildings of their street; mosques have one or two minarets.
      const name = p.church === 2 ? 'Stone_A' : p.church === 1 ? 'Church_Local' : p.minarets > 1 ? 'Mosque_Local2' : 'Mosque_Local';
      const y = groundUnder(p.x, p.z, p.size * .6);
      add(name, { x: p.x, z: p.z, matrix: p.church === 2 ? matrix(p.x, p.z, p.yaw, p.size, p.size * .9, p.size, y) : matrix(p.x, p.z, p.yaw, p.size, p.size, p.size, y), worship: p.church !== 2 });
    }
    for (const [name, list] of byModel) {
      const worship = list[0].worship;
      crowd(name, list, worship ? ['#ffffff', '#fbf6ee', '#f4efe6'] : WALLS);
      // Tiled roofs are a part of their own, dealt their own colours.
      const tiled = crowds.at(-1)?.name === name && crowds.at(-1).meshes.find(mesh => mesh.material.name === 'CityTiles');
      if (tiled) { const tint = new Float32Array(list.length * 3), color = new THREE.Color(); list.forEach((item, i) => color.set(TILES[Math.floor(hash(item.x, item.z, 5) * TILES.length)]).toArray(tint, i * 3)); tiled.instanceColor = new THREE.InstancedBufferAttribute(tint, 3); }
    }
    const trees = new Map();
    for (const t of data.trees) {
      if (t.tier > tier || !clear(t.x, t.z, 0) || underBridge(t.x, t.z, .004) || onLine(t.x, t.z, .005, .005, 0)) continue;
      const name = CITY.treeModels[t.model], s = (TREE_HEIGHT[name] || .03) * t.scale;
      if (!trees.has(name)) trees.set(name, []);
      trees.get(name).push({ x: t.x, z: t.z, matrix: matrix(t.x, t.z, hash(t.x, t.z, 7) * PI * 2, s, s, s, groundUnder(t.x, t.z, .004)) });
    }
    for (const [name, list] of trees) crowd(name, list, LEAVES[name] || LEAVES.Tree_Round);
    table.requestFrame?.();
  };
  if (detail === 'full' || detail === 'balanced') Promise.all([cityPlacements(), NETWORK[detail] && TRANSPORT ? transportData() : null]).then(([data, net]) => populate(data, net));

  // ---- Landmarks at their real places, facing the way the real buildings do.
  const landmarks = detail === 'off' ? [] : LANDMARKS;
  const placed = [];
  for (const l of landmarks) {
    const name = LANDMARK_MODEL[l.kind], s = HM * EXAG * (l.scale || 1);
    if (!name) continue;
    const part = at(l.x, l.z, l.yaw, s, groundUnder(l.x, l.z, l.r * .7)), extra = {};
    if (l.kind === 'tower') extra.BroadcastGlow = glow('#c58cff', 1.6, '#e6eaee');
    if (l.kind === 'lighthouse') { const light = glow('#fff2c8', 3, '#f6f1e2'); lights.push(light); extra.LighthouseLamp = light; }
    if (!place(name, part, extra)) continue;
    if (l.kind === 'grand') for (const [dx, dz] of MINARETS[l.minarets] || []) place('Minaret', part, {}, [dx, 0, dz]);
    if (l.kind === 'small') for (const [dx, dz] of SMALL_MINARETS) place('Minaret', part, {}, [dx, 0, dz])?.scale.setScalar(.55);
    placed.push({ x: l.x, z: l.z, r: l.r * .8, h: LANDMARK_HEIGHT[l.kind] * s, y: part.position.y });
  }

  // ---- The bridges, end to end where the real ones cross the water: each model runs along +x from its end a,
  // standing on the water, its deck at RELIEF of its true height (as the ground is) so the roads climb the hills to
  // it, its towers as tall beside the deck as in life (liftBridge).
  if (detail !== 'off') for (const bridge of bridgeDeck()) {
    const [bx, bz] = bridge.b, part = at(bridge.ax, bridge.az, Math.atan2(-(bz - bridge.az), bx - bridge.ax), HM, SEA);
    const made = place(bridge.model, part);
    if (made && BRIDGE_DECK[bridge.model]) liftBridge(made, bridge);
  }

  // ---- Ferries on the real lines, calling at every pier and turning round at the ends.
  const DWELL = 3.2;
  const boats = detail === 'off' ? [] : MAP.ferries.map((line, n) => {
    const scale = HM * EXAG * line.size / .5, mesh = new THREE.Group(); mesh.rotation.order = 'YXZ'; mesh.scale.setScalar(scale); group.add(mesh);
    const hull = place('CityFerry', mesh);
    // Its wake: the hull's beam and the stern's distance behind the middle, in board units.
    if (hull) {
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(hull), size = box.getSize(new THREE.Vector3());
      group.add(water.wake({ mesh }, size.x, Math.max(-box.min.z, size.z / 2) * .92));
    }
    const points = line.points.map(([x, z]) => new THREE.Vector2(x, z)), lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    const stops = line.stops.map(i => lengths[i]), start = .15 + (n * .37) % .7;
    const boat = { mesh, points, lengths, stops, at: 0, dir: 1, s: stops[0] + (stops[1] - stops[0]) * start, wait: 0, speed: .16 + line.size * .12, phase: n * 3.1, reach: .4 * scale, here: new THREE.Vector3() };
    const spot = pointAt(boat, boat.s), ahead = pointAt(boat, boat.s + .05);
    boat.here.set(spot.x, 0, spot.y); mesh.position.set(spot.x, TOP + .002, spot.y); mesh.rotation.y = Math.atan2(ahead.x - spot.x, ahead.y - spot.y);
    return boat;
  });
  // ---- Roads, railways and trains where the real ones run: decks raised on piers over the bridges, lamps along
  // the main roads, and trains back and forth on the lines (round the loop at Moda).
  const network = NETWORK[detail], made = [], trains = [], fleets = [];
  const carDummy = new THREE.Object3D(); carDummy.rotation.order = 'YXZ';
  const buildNetwork = data => {
    if (!data || !group.parent || !network) return;
    const roadTexture = new THREE.CanvasTexture(roadCanvas()), trackTexture = new THREE.CanvasTexture(trackCanvas());
    for (const texture of [roadTexture, trackTexture]) { texture.colorSpace = THREE.SRGBColorSpace; texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 8; made.push(texture); }
    // Concrete seen from both sides: the deck's edge walls rise past it as parapets, their backs facing the road.
    const concrete = new THREE.MeshStandardMaterial({ color: '#c4bfb5', roughness: .88, side: THREE.DoubleSide }); made.push(concrete);
    // The lettering printed on the map (paintMap's clear sheet, as the water shows it) lies over the roads and
    // railways too, so a name reads across a street as it does on a printed map.
    const ink = letters && new THREE.CanvasTexture(letters);
    if (ink) { ink.flipY = false; ink.colorSpace = THREE.SRGBColorSpace; ink.premultiplyAlpha = true; ink.anisotropy = 8; made.push(ink); }
    const surface = (map, offset, warm) => {
      const material = new THREE.MeshStandardNodeMaterial({ roughness: .9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -offset, emissive: '#ffb45e', emissiveIntensity: 0 });
      if (ink) { const over = tslTexture(ink, positionWorld.xz.add(EDGE).div(2 * EDGE)); material.colorNode = tslTexture(map, uv()).rgb.mul(over.a.oneMinus()).add(over.rgb); } else material.map = map;
      if (warm) { material.userData.night = warm; nights.add(material); }
      made.push(material); return material;
    };
    const roadMaterials = Object.fromEntries(network.roads.map(name => [name, surface(roadTexture, ROAD_STYLE[name].offset, ROAD_STYLE[name].glow)]));
    const railMaterial = surface(trackTexture, 3, 0), tramMaterial = surface(trackTexture, 12, .04);
    const sheets = new Map(), sides = new Sheet(), lamps = { Lamp_Single: [], Lamp_Double: [] }, widths = TRANSPORT.widths;
    const sheetFor = material => { if (!sheets.has(material)) sheets.set(material, new Sheet()); return sheets.get(material); };

    // A line as runs of ribbon, broken where it would cross the decks, the title or the compass. It runs on under
    // the lettering, which is printed over it (surface).
    function lay(pts, g, w, base, material, column, columns, period, lamp, joins = {}) {
      const n = pts.length / 3;
      const open = k => {
        const x0 = pts[k * 3], z0 = pts[k * 3 + 1], x1 = pts[k * 3 + 3], z1 = pts[k * 3 + 4], steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .03);
        for (let i = 0; i <= steps; i++) if (!clear(x0 + (x1 - x0) * i / steps, z0 + (z1 - z0) * i / steps, w / 2, false)) return false;
        return true;
      };
      let start = 0;
      for (let k = 0; k < n - 1; k++) if (!open(k)) { if (k > start) ribbon(pts, g, start, k, w, base, material, column, columns, period, lamp, start ? null : joins.before); start = k + 1; }
      if (n - 1 > start) ribbon(pts, g, start, n - 1, w, base, material, column, columns, period, lamp, start ? null : joins.before, joins.after);
    }
    // H: the lift over the ground, G: the ground over the board's top. before, after: the heading of the line that
    // carries on past the first point or the last, so the end is mitred to meet it.
    function ribbon(pts, g, a, b, w, base, material, column, columns, period, lamp, before = null, after = null) {
      const count = b - a + 1, X = k => pts[(a + k) * 3], Z = k => pts[(a + k) * 3 + 1], H = k => pts[(a + k) * 3 + 2], G = k => g[a + k];
      // Each point's offset to the right of the line, mitred at the bends; the distance along it.
      const rx = new Float32Array(count), rz = new Float32Array(count), s = new Float32Array(count);
      for (let k = 0; k < count; k++) {
        const kp = Math.max(0, k - 1), kn = Math.min(count - 1, k + 1);
        let ax = X(k) - X(kp), az = Z(k) - Z(kp), bx = X(kn) - X(k), bz = Z(kn) - Z(k);
        if (!k && before) [ax, az] = before;
        if (k === count - 1 && after) [bx, bz] = after;
        const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
        if (la > 1e-9) { ax /= la; az /= la; } else { ax = bx / (lb || 1); az = bz / (lb || 1); }
        if (lb > 1e-9) { bx /= lb; bz /= lb; } else { bx = ax; bz = az; }
        let tx = ax + bx, tz = az + bz; const lt = Math.hypot(tx, tz);
        if (lt < 1e-6) { tx = ax; tz = az; } else { tx /= lt; tz /= lt; }
        const reach = w / 2 / Math.max(.45, tx * ax + tz * az);
        rx[k] = -tz * reach; rz[k] = tx * reach;
        if (k) s[k] = s[k - 1] + la;
      }
      // Each edge's surface and underside. On the ground the edges lie on the ground beside them, so a road
      // across a slope lies along it and neither edge sinks into the hill; lifted clear by a bridge, the deck
      // levels out with its middle (or the ground at an edge, if that is higher).
      const yl = new Float32Array(count), yr = new Float32Array(count), bl = new Float32Array(count), br = new Float32Array(count);
      for (let k = 0; k < count; k++) {
        const mid = TOP + G(k) + base + H(k), lifted = Math.min(1, H(k) / DECK_THICK);
        for (const [side, ys, bs] of [[-1, yl, bl], [1, yr, br]]) {
          const ground = groundAt(X(k) + side * rx[k], Z(k) + side * rz[k]), along = ground + base + H(k), level = Math.max(mid, ground + base);
          ys[k] = along + (level - along) * lifted;
          bs[k] = H(k) > DECK_THICK ? ys[k] - DECK_THICK : ground;
        }
      }
      const u0 = (column + 3 / 64) / columns, u1 = (column + 61 / 64) / columns;
      const top = sheetFor(material);
      for (let k = 0; k < count; k++) {
        const left = top.vert(X(k) - rx[k], yl[k], Z(k) - rz[k], 0, 1, 0, u0, s[k] / period);
        top.vert(X(k) + rx[k], yr[k], Z(k) + rz[k], 0, 1, 0, u1, s[k] / period);
        if (k) top.quad(left - 2, left - 1, left + 1, left);
      }
      // Where the deck rises off the map: its edges down to the ground, or to its underside where it is lifted
      // (with parapets along the top), and its ends. On the ground the edge is a kerb a pixel high at the
      // closest view, so it is left out.
      const lip = k => (H(k) > DECK_THICK ? PARAPET : 0), raised = k => H(k) > RAISED;
      for (let k = 1; k < count; k++) {
        if (!raised(k - 1) && !raised(k)) continue;
        const dx = X(k) - X(k - 1), dz = Z(k) - Z(k - 1), l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
        const L0x = X(k - 1) - rx[k - 1], L0z = Z(k - 1) - rz[k - 1], L1x = X(k) - rx[k], L1z = Z(k) - rz[k];
        const R0x = X(k - 1) + rx[k - 1], R0z = Z(k - 1) + rz[k - 1], R1x = X(k) + rx[k], R1z = Z(k) + rz[k];
        sides.face([[R0x, yr[k - 1] + lip(k - 1), R0z], [R0x, br[k - 1], R0z], [R1x, br[k], R1z], [R1x, yr[k] + lip(k), R1z]], [nx, 0, nz]);
        sides.face([[L1x, yl[k] + lip(k), L1z], [L1x, bl[k], L1z], [L0x, bl[k - 1], L0z], [L0x, yl[k - 1] + lip(k - 1), L0z]], [-nx, 0, -nz]);
        if (H(k - 1) > DECK_THICK || H(k) > DECK_THICK) sides.face([[L0x, bl[k - 1], L0z], [L1x, bl[k], L1z], [R1x, br[k], R1z], [R0x, br[k - 1], R0z]], [0, -1, 0]);
      }
      const cap = (k, sign) => {
        const kn = sign > 0 ? k - 1 : k + 1, dx = (X(k) - X(kn)) * sign, dz = (Z(k) - Z(kn)) * sign, l = Math.hypot(dx, dz) || 1;
        const L = [X(k) - rx[k], Z(k) - rz[k]], R = [X(k) + rx[k], Z(k) + rz[k]], lt = yl[k] + lip(k), rt = yr[k] + lip(k);
        if (sign > 0) sides.face([[R[0], rt, R[1]], [R[0], br[k], R[1]], [L[0], bl[k], L[1]], [L[0], lt, L[1]]], [dx / l, 0, dz / l]);
        else sides.face([[L[0], lt, L[1]], [L[0], bl[k], L[1]], [R[0], br[k], R[1]], [R[0], rt, R[1]]], [dx / l, 0, dz / l]);
      };
      if (count > 1) { if (raised(0)) cap(0, -1); if (raised(count - 1)) cap(count - 1, 1); }
      // Piers under the lifted stretches, and lamps along the lit roads.
      const along = (gap, first, each) => {
        for (let k = 1, next = first; k < count; k++) {
          while (next <= s[k]) {
            const f = (next - s[k - 1]) / ((s[k] - s[k - 1]) || 1), dx = X(k) - X(k - 1), dz = Z(k) - Z(k - 1), l = Math.hypot(dx, dz) || 1;
            each(X(k - 1) + dx * f, Z(k - 1) + dz * f, H(k - 1) + (H(k) - H(k - 1)) * f, dx / l, dz / l, G(k - 1) + (G(k) - G(k - 1)) * f);
            next += gap;
          }
        }
      };
      along(.045, .02, (px, pz, h, tx, tz, ground) => {
        if (h < DECK_THICK + .0025) return;
        const half = w * .22, a = .0018, nx = -tz, nz = tx, yTop = TOP + ground + base + h - DECK_THICK, P = (u, v) => [px + tx * u + nx * v, pz + tz * u + nz * v];
        const ring = [P(-a, -half), P(-a, half), P(a, half), P(a, -half)], foot = Math.min(...ring.map(([x, z]) => groundAt(x, z))) - .002;
        for (let i = 0; i < 4; i++) {
          const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % 4], ex = x1 - x0, ez = z1 - z0, el = Math.hypot(ex, ez) || 1;
          sides.face([[x0, yTop, z0], [x0, foot, z0], [x1, foot, z1], [x1, yTop, z1]], [-ez / el, 0, ex / el]);
        }
      });
      if (lamp) along(LAMP_GAP, LAMP_GAP * hash(X(0), Z(0), 9), (px, pz, h, tx, tz, ground) => {
        const nx = -tz, nz = tx, inset = lamp === 'single' ? w / 2 - .0015 : 0, x = px - nx * inset, z = pz - nz * inset;
        if (!clear(x, z, .004)) return;
        // On the road beside it: the ground there where the road lies on the ground, the deck's level where lifted.
        const y = h > RAISED ? TOP + ground + base + h : groundAt(x, z) + base + h;
        lamps[lamp === 'single' ? 'Lamp_Single' : 'Lamp_Double'].push(matrix(x, z, Math.atan2(nx, nz), HM * 1.6, HM * 1.6, HM * 1.6, y));
      });
    }

    for (const chain of data.chains) {
      if (chain.type < 16) {
        const name = TRANSPORT.roads[chain.type & 7], oneway = chain.type & 8, material = roadMaterials[name];
        if (!material) continue;
        const style = ROAD_STYLE[name];
        lay(chain.pts, chain.g, widths[name] * (oneway ? TRANSPORT.oneway : 1), style.base, material, oneway ? (name === 'link' ? 3 : 0) : style.column, 4, ROAD_PERIOD,
          network.lamps.includes(name) ? (oneway ? 'single' : 'double') : null, chain);
      } else {
        const kind = TRANSPORT.rails[chain.type - 16];
        if (kind === 'siding' && !network.sidings) continue;
        const tram = kind === 'tram';
        lay(chain.pts, chain.g, widths[kind], tram ? TRAM_BASE : RAIL_BASE, tram ? tramMaterial : railMaterial, tram ? 1 : 0, 2, TRACK_PERIOD, null, chain);
      }
    }
    for (const [material, sheet] of sheets) {
      if (sheet.empty) continue;
      const mesh = new THREE.Mesh(sheet.geometry(), material); mesh.userData.ownGeometry = true; mesh.receiveShadow = true; group.add(mesh);
    }
    if (!sides.empty) { const mesh = new THREE.Mesh(sides.geometry(), concrete); mesh.userData.ownGeometry = true; mesh.receiveShadow = true; mesh.castShadow = shadows; group.add(mesh); }
    // The lamps, instanced; their heads light up at night.
    for (const [name, list] of Object.entries(lamps)) {
      const parts = modelMeshes(name);
      if (!parts.length || !list.length) continue;
      const array = new Float32Array(list.length * 16); list.forEach((m, i) => m.toArray(array, i * 16));
      const matrices = new THREE.InstancedBufferAttribute(array, 16);
      for (const part of parts) { const mesh = new THREE.InstancedMesh(part.geometry, swaps[part.name] || part.material, list.length); mesh.instanceMatrix = matrices; mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh); }
    }

    // The trains. Where two routes of a line run side by side they are its two tracks: the trains go out along
    // one and back along the other, spaced evenly in time so they never meet. A single track has one train back
    // and forth; a loop has its trains round and round.
    const lines = data.routes.filter(route => TRAINS[route.train]).map(route => ({ ...measure(route.pts), train: route.train, loop: route.loop }));
    const pairs = [];
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j];
      if (a.train !== b.train || a.loop || b.loop) continue;
      const score = Math.min(alongside(a, b), alongside(b, a));
      if (score > .7) pairs.push([score, a, b]);
    }
    pairs.sort((p, q) => q[0] - p[0]);
    const services = [];
    for (const [, a, b] of pairs) {
      if (a.taken || b.taken) continue;
      const turn = gapBetween(b, 0, a, 1) < gapBetween(b, 0, a, 0);
      if (Math.max(gapBetween(a, 1, b, turn ? 0 : 1), gapBetween(a, 0, b, turn ? 1 : 0)) > .06) continue;
      a.taken = b.taken = true;
      services.push({ train: a.train, legs: [{ line: a, dir: 1 }, { line: b, dir: turn ? 1 : -1 }] });
    }
    // A route left over that mostly runs beside a line already served is a third track or a branch of it: its
    // trains would run alongside and through the others, so it has none.
    const served = lines.filter(line => line.taken);
    for (const line of lines) {
      if (line.taken || (!line.loop && served.some(other => other.train === line.train && alongside(line, other) > .5))) continue;
      services.push({ train: line.train, legs: line.loop ? [{ line, dir: 1 }] : [{ line, dir: 1 }, { line, dir: -1 }], loop: line.loop, single: !line.loop });
    }
    const scale = HM * EXAG, gap = .004 * scale;
    services.forEach((service, index) => {
      const spec = TRAINS[service.train];
      const cars = spec.cars.map(([name, l, back]) => ({ name, length: l * scale, back: Boolean(back) }));
      const span = cars.reduce((sum, car) => sum + car.length, 0) + gap * (cars.length - 1);
      let offset = span / 2;
      for (const car of cars) { car.offset = offset - car.length / 2; offset -= car.length + gap; }
      if (service.legs.some(leg => leg.line.length < span * 1.6)) return;
      // Each leg's run: speeding up over the first stretch, cruising, slowing into the far end, then a wait.
      let period = 0;
      for (const leg of service.legs) {
        leg.run = leg.line.length - (service.loop ? 0 : span);
        leg.ease = service.loop ? 0 : Math.min(.12, leg.run / 2);
        leg.speedUp = 2 * leg.ease / spec.speed; leg.cruise = (leg.run - 2 * leg.ease) / spec.speed;
        leg.time = 2 * leg.speedUp + leg.cruise + (service.loop ? 0 : DWELL); period += leg.time;
      }
      const reach = service.legs[0].line.length;
      const count = service.single ? 1 : Math.max(1, Math.min(service.loop ? 3 : 4, Math.round((service.loop ? 1 : 2) * reach / spec.every)));
      const start = hash(index, reach, 5) * period;
      for (let i = 0; i < count; i++) {
        const train = { service, spec, cars, span, period, base: service.train === 'tram' || service.train === 'heritage' ? TRAM_BASE : RAIL_BASE, phase: (start + period * i / count) % period, stripe: new THREE.Color(spec.stripe) };
        placeTrain(train); trains.push(train);
      }
    });
    const byModel = new Map();
    trains.forEach(train => train.cars.forEach(car => { if (!byModel.has(car.name)) byModel.set(car.name, []); byModel.get(car.name).push({ train, car }); }));
    for (const [name, entries] of byModel) {
      const parts = modelMeshes(name);
      if (!parts.length) continue;
      const matrices = new THREE.InstancedBufferAttribute(new Float32Array(entries.length * 16), 16); matrices.setUsage(THREE.DynamicDrawUsage);
      for (const part of parts) {
        let material = swaps[part.name] || part.material, tint = null;
        if (part.name === 'TrainStripe') {
          material = part.material.clone(); material.color.set('#ffffff'); made.push(material);
          tint = new THREE.InstancedBufferAttribute(new Float32Array(entries.length * 3), 3);
          entries.forEach(({ train }, i) => train.stripe.toArray(tint.array, i * 3));
        }
        const mesh = new THREE.InstancedMesh(part.geometry, material, entries.length);
        mesh.instanceMatrix = matrices; if (tint) mesh.instanceColor = tint;
        mesh.castShadow = shadows; mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh);
      }
      fleets.push({ entries, matrices });
    }
    poseTrains([]);
    table.requestFrame?.();
  };
  if (network && TRANSPORT) transportData().then(buildNetwork);

  // Where a line is at a distance along it: x, z and its lift.
  const front = new Float32Array(3), rear = new Float32Array(3);
  function lineAt(line, s, out) {
    const { pts, s: ss, length, loop } = line;
    s = loop ? ((s % length) + length) % length : Math.max(0, Math.min(length, s));
    let lo = 0, hi = ss.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ss[mid] <= s) lo = mid; else hi = mid; }
    const t = (s - ss[lo]) / ((ss[hi] - ss[lo]) || 1);
    for (let i = 0; i < 3; i++) out[i] = pts[lo * 3 + i] + (pts[hi * 3 + i] - pts[lo * 3 + i]) * t;
    return out;
  }
  // Each car between its bogies, turned and tilted to the track; hidden off the map's open ground and under dice.
  function poseTrains(dice) {
    for (const { entries, matrices } of fleets) {
      entries.forEach(({ train, car }, i) => {
        const centre = train.c + train.dir * car.offset, reach = car.length * .36 * train.dir;
        lineAt(train.line, centre + reach, front); lineAt(train.line, centre - reach, rear);
        const x = (front[0] + rear[0]) / 2, z = (front[1] + rear[1]) / 2, flat = Math.hypot(front[0] - rear[0], front[1] - rear[1]);
        let yaw = Math.atan2(front[0] - rear[0], front[1] - rear[1]), pitch = -Math.atan2(front[2] - rear[2], flat || 1);
        if (car.back) { yaw += PI; pitch = -pitch; }
        const hidden = !clear(x, z, 0) || dice.some(die => die.y - TOP < .7 && Math.hypot(die.x - x, die.z - z) < DUCK * .8);
        carDummy.position.set(x, TOP + train.base + (front[2] + rear[2]) / 2, z); carDummy.rotation.set(pitch, yaw, 0);
        carDummy.scale.setScalar(hidden ? 1e-5 : HM * EXAG); carDummy.updateMatrix();
        carDummy.matrix.toArray(matrices.array, i * 16);
      });
      matrices.needsUpdate = true;
    }
  }
  // Where a train is at a time in its round: which leg it is on, how far along it, and which way it faces.
  function placeTrain(train) {
    const { service, span } = train;
    let t = train.phase;
    for (const leg of service.legs) {
      if (t >= leg.time) { t -= leg.time; continue; }
      let d;
      if (service.loop) d = t / leg.time * leg.run;
      else {
        const a = train.spec.speed / (leg.speedUp || 1);
        if (t < leg.speedUp) d = a * t * t / 2;
        else if (t < leg.speedUp + leg.cruise) d = leg.ease + train.spec.speed * (t - leg.speedUp);
        else { const left = Math.max(0, 2 * leg.speedUp + leg.cruise - t); d = leg.run - a * left * left / 2; }
      }
      train.line = leg.line; train.dir = leg.dir;
      train.c = service.loop ? d : leg.dir > 0 ? span / 2 + d : leg.line.length - span / 2 - d;
      return;
    }
  }
  function runTrains(dt) {
    for (const train of trains) { train.phase = (train.phase + dt) % train.period; placeTrain(train); }
  }
  function pointAt(boat, s) {
    const { points, lengths } = boat;
    s = Math.max(0, Math.min(lengths[lengths.length - 1], s));
    let i = 1; while (i < lengths.length - 1 && lengths[i] < s) i++;
    const t = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    return points[i - 1].clone().lerp(points[i], t);
  }

  // The buildings and trees under the dice: squash those within reach of a die near the board, let the rest up.
  const ducking = new Set(), near = new Set();
  function duck(dice, dt) {
    near.clear();
    for (const die of dice) {
      if (die.y - TOP > .7) continue;
      for (let cx = Math.floor((die.x - DUCK) / CELL); cx <= Math.floor((die.x + DUCK) / CELL); cx++) {
        for (let cz = Math.floor((die.z - DUCK) / CELL); cz <= Math.floor((die.z + DUCK) / CELL); cz++) {
          for (const [c, i, x, z] of grid.get(`${cx},${cz}`) || []) if (Math.hypot(x - die.x, z - die.z) < DUCK) { const key = c * 1048576 + i; near.add(key); ducking.add(key); }
        }
      }
    }
    if (!ducking.size) return false;
    const touched = new Map(), rate = Math.min(1, dt * 12);
    for (const key of ducking) {
      const c = Math.floor(key / 1048576), i = key % 1048576, entry = crowds[c], target = near.has(key) ? FLAT : 1;
      let s = entry.squash[i] + (target - entry.squash[i]) * rate;
      if (target === 1 && s > .995) { s = 1; ducking.delete(key); }
      entry.squash[i] = s;
      const array = entry.matrices.array, o = i * 16;
      for (let k = 4; k < 7; k++) array[o + k] = entry.base[o + k] * s;
      const span = touched.get(entry) || [i, i]; touched.set(entry, [Math.min(span[0], i), Math.max(span[1], i)]);
    }
    for (const [entry, [lo, hi]] of touched) { entry.matrices.clearUpdateRanges(); entry.matrices.addUpdateRange(lo * 16, (hi - lo + 1) * 16); entry.matrices.needsUpdate = true; }
    return ducking.size > 0;
  }

  const want = new THREE.Vector3(), away = new THREE.Vector3();
  let night = false;
  return {
    group, boats, detail,
    // Things the dice bounce off: {x, z, r, h}. The ordinary buildings duck instead.
    obstacles: () => [...placed, ...boats.map(boat => ({ x: boat.mesh.position.x, z: boat.mesh.position.z, r: boat.reach, h: .1 }))],
    setNight(on) {
      night = on;
      for (const material of nights) material.emissiveIntensity = on ? material.userData.night : 0;
      water.night.value = on ? 1 : 0;
    },
    // dt and time in seconds. Ferries wait while the dice are thrown, and steer around dice left on the water.
    // With lively off only the ducking runs. Returns true while buildings are still ducking or rising.
    update(dt, time, { hold = false, dice = [], lively = true } = {}) {
      const busy = duck(dice, dt);
      if (fleets.length && (lively || dice.length)) { if (lively) runTrains(dt); poseTrains(dice); }
      if (!lively) return busy;
      if (night) lights.forEach((light, i) => { light.emissiveIntensity = (time * .45 + i * .37) % 1 < .18 ? 4 : .35; });
      for (const boat of boats) {
        if (!hold) {
          if (boat.wait > 0) boat.wait -= dt;
          else {
            const target = boat.stops[boat.at + boat.dir], left = Math.abs(target - boat.s);
            // Ease into each pier and out again.
            const step = Math.min(left, boat.speed * dt * Math.max(.22, Math.min(1, left / .3, Math.abs(boat.s - boat.stops[boat.at]) / .2 + .22)));
            boat.s += Math.sign(target - boat.s) * step;
            if (left - step < 1e-4) { boat.s = target; boat.at += boat.dir; boat.wait = DWELL; if (boat.at === 0 || boat.at === boat.stops.length - 1) boat.dir = -boat.dir; }
          }
        }
        const spot = pointAt(boat, boat.s); want.set(spot.x, 0, spot.y);
        for (const die of dice) {
          away.set(want.x - die.x, 0, want.z - die.z);
          const gap = away.length(), keep = boat.reach + .4;
          if (gap < keep) { if (gap < 1e-3) away.set(1, 0, 0); else away.divideScalar(gap); want.set(die.x + away.x * keep, 0, die.z + away.z * keep); }
        }
        away.subVectors(want, boat.here);
        if (away.lengthSq() > 1e-7) { const turn = Math.atan2(away.x, away.z) - boat.mesh.rotation.y; boat.mesh.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 2.5); }
        boat.here.lerp(want, Math.min(1, dt * 2));
        boat.mesh.position.set(boat.here.x, TOP + .002 + Math.sin(time * 1.7 + boat.phase) * .0015, boat.here.z);
        boat.mesh.rotation.z = Math.sin(time * 1.3 + boat.phase) * .03;
      }
      water.update(dt);
      return busy;
    },
    // Free what this city made (the models' own geometry and materials are shared and stay).
    dispose() {
      group.removeFromParent();
      group.traverse(object => { if (object.userData.ownGeometry) object.geometry?.dispose(); if (object.userData.ownMaterial) object.material?.dispose(); });
      for (const material of nights) if (material.userData.cityOwn) material.dispose();
      water.dispose();
      for (const thing of made) thing.dispose();
    },
  };
}
