// The room the Istanbul Exchange table stands in: a sitting room above the Bosphorus. Three tall windows look
// out on the strait (built in 3D by outside.js, by day or by night), there is herringbone parquet under a wool carpet,
// panelled walls, a bookcase, a sideboard with the tea things, a plant and two lamps, a walnut door with a coat stand
// beside it, framed paintings of the city, brass wall lights, and a coffee corner where Turkish coffee is brewed
// in hot sand. Also the tea glass or coffee cup that stands at every player's place. The furniture, the table and
// the tea and coffee things are Blender models (models.js) once they have arrived, with the plain shapes below
// until then; the floor, carpet and walls are painted here.
import * as THREE from 'three/webgpu';
import { hasModel, model, modelMeshes } from './models.js?v=20261213-24';
import { buildOutside } from './outside.js?v=20261213-24';

const PI = Math.PI;
// The table: half its width, how thick its top is, and how far below the top the floor lies. One unit is about 4 cm.
export const TABLE = { half: 12.4, top: .7, floor: 18 };
// The room: half its width and depth, its ceiling above the tabletop, and where the wall panelling ends.
export const ROOM = { x: 62, z: 58, ceiling: 46, rail: 2 };
const WINDOWS = { centres: [-30, 0, 30], width: 22, top: 34 };
// How many sips a full glass of tea and a cup of Turkish coffee hold.
export const SIPS = { tea: 5, coffee: 4 };
// The door in the left-hand wall (where along it, how wide and tall its opening is) and the coffee corner on the
// right-hand wall; both are on the side of the room behind the player at the front of the table.
const DOOR = { z: 36, width: 22.6, height: 52 }, CORNER = { z: 34 };
// The framed pictures (Blender frames, tools/build_room.py) and the size of the picture each shows.
const FRAMES = { Painting_Large: [30, 16.875], Painting_Medium: [18, 12], Painting_Portrait: [10.5, 14], Painting_Small: [13.5, 9] };
// What hangs where: the frame, the picture (a board space's illustration in assets/art), where the part that shows
// starts (a share of the picture's width, which is wider than most frames), the picture's middle and which way it faces.
const PAINTINGS = [
  ['Painting_Large', 'space-35', 0, [0, 21, ROOM.z], PI],
  ['Painting_Portrait', 'space-37', .28, [-36, 21, ROOM.z], PI],
  ['Painting_Portrait', 'space-27', .29, [36, 21, ROOM.z], PI],
  ['Painting_Medium', 'space-26', .078, [-ROOM.x, 21, -41], PI / 2],
  ['Painting_Medium', 'space-34', .078, [ROOM.x, 21, -42], -PI / 2],
  ['Painting_Small', 'space-23', .078, [ROOM.x, 32, CORNER.z], -PI / 2],
];

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}
function seeded(seed) {
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const shade = ([r, g, b], k) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;

// Herringbone parquet. Planks are four times as long as they are wide, so the pattern repeats every eight
// plank widths and the texture tiles without a seam.
function parquetCanvas() {
  const size = 1024, w = 32, n = 4, [canvas, c] = makeCanvas(size, size), cells = size / w;
  const tone = (k, m, v) => { const h = Math.sin(((k % cells + cells) % cells) * 12.9898 + ((m % 4 + 4) % 4) * 78.233 + v * 37.719) * 43758.5453; return h - Math.floor(h); };
  const plank = (x, y, across, k, m) => {
    const t = tone(k, m, across ? 1 : 2), base = [150 + t * 34, 106 + t * 26, 64 + t * 18], pw = across ? w * n : w, ph = across ? w : w * n;
    c.fillStyle = shade(base, 1); c.fillRect(x, y, pw, ph);
    // Grain runs along the plank.
    for (let i = 0; i < 7; i++) {
      const g = tone(k + i, m, 3 + i), offset = 3 + g * (w - 6);
      c.strokeStyle = shade(base, g > .5 ? 1.09 : .9); c.globalAlpha = .5; c.lineWidth = 1 + g;
      c.beginPath(); if (across) { c.moveTo(x, y + offset); c.lineTo(x + pw, y + offset + (g - .5) * 3); } else { c.moveTo(x + offset, y); c.lineTo(x + offset + (g - .5) * 3, y + ph); } c.stroke();
    }
    c.globalAlpha = 1; c.strokeStyle = 'rgba(40,24,12,.55)'; c.lineWidth = 1.5; c.strokeRect(x + .75, y + .75, pw - 1.5, ph - 1.5);
  };
  for (let k = -n - 1; k < cells + 1; k++) for (let m = -5; m < 6; m++) { const x = (k + 2 * n * m) * w, y = k * w; plank(x, y, true, k, m); plank(x, y + w, false, k, m); }
  return canvas;
}

// A wool carpet in the Anatolian manner: a red field of small diamonds, a navy medallion, three borders, and fringes.
function carpetCanvas() {
  const W = 1024, H = 768, fringe = 28, [canvas, c] = makeCanvas(W, H), rng = seeded(11);
  const red = '#7b2a22', navy = '#1d2c44', cream = '#e3d5b4', gold = '#c08a3c', teal = '#2f6b66';
  const diamond = (x, y, rx, ry, fill, line) => { c.beginPath(); c.moveTo(x, y - ry); c.lineTo(x + rx, y); c.lineTo(x, y + ry); c.lineTo(x - rx, y); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = 3; c.stroke(); } };
  c.strokeStyle = cream; c.lineWidth = 2;
  for (let y = 4; y < H; y += 6) { c.beginPath(); c.moveTo(0, y + rng() * 2); c.lineTo(fringe, y + rng() * 3 - 1); c.moveTo(W - fringe, y + rng() * 3 - 1); c.lineTo(W, y + rng() * 2); c.stroke(); }
  const band = (inset, color) => { c.fillStyle = color; c.fillRect(fringe + inset, inset, W - 2 * (fringe + inset), H - 2 * inset); };
  band(0, navy); band(14, cream); band(22, red);
  // The main border: diamonds on red, between two cream lines.
  for (let x = fringe + 60; x < W - fringe - 40; x += 46) for (const y of [52, H - 52]) diamond(x, y, 17, 20, x % 92 < 46 ? navy : teal, cream);
  for (let y = 98; y < H - 80; y += 46) for (const x of [fringe + 52, W - fringe - 52]) diamond(x, y, 20, 17, y % 92 < 46 ? teal : navy, cream);
  band(84, cream); band(92, gold); band(100, red);
  // The field: rows of small diamonds, then the medallion and its four corner pieces.
  for (let y = 132; y < H - 120; y += 36) for (let x = fringe + 132 + (y % 72 ? 0 : 22); x < W - fringe - 122; x += 44) diamond(x, y, 7, 9, (x + y) % 3 ? gold : cream);
  for (const [x, y] of [[fringe + 100, 100], [W - fringe - 100, 100], [fringe + 100, H - 100], [W - fringe - 100, H - 100]]) { diamond(x, y, 104, 88, navy, cream); diamond(x, y, 62, 52, teal, gold); }
  diamond(W / 2, H / 2, 250, 204, navy, cream); diamond(W / 2, H / 2, 206, 166, red, gold); diamond(W / 2, H / 2, 150, 120, cream); diamond(W / 2, H / 2, 132, 104, teal, navy); diamond(W / 2, H / 2, 74, 58, red, cream); diamond(W / 2, H / 2, 30, 24, gold);
  for (const side of [-1, 1]) { diamond(W / 2 + side * 290, H / 2, 34, 46, gold, cream); diamond(W / 2, H / 2 + side * 236, 46, 28, gold, cream); }
  // The weave: fine lines across, and wear in the wool.
  c.globalAlpha = .1; c.strokeStyle = '#000'; c.lineWidth = 1;
  for (let y = 0; y < H; y += 3) { c.beginPath(); c.moveTo(fringe, y + .5); c.lineTo(W - fringe, y + .5); c.stroke(); }
  for (let i = 0; i < 2600; i++) { c.fillStyle = rng() > .5 ? '#fff' : '#000'; c.globalAlpha = .05; c.fillRect(fringe + rng() * (W - 2 * fringe), rng() * H, 2 + rng() * 5, 1.5); }
  c.globalAlpha = 1;
  return canvas;
}

// Painted panelling: one raised panel per repeat, a skirting board below and a rail on top.
function panelCanvas() {
  const size = 512, [canvas, c] = makeCanvas(size, size);
  c.fillStyle = '#22364a'; c.fillRect(0, 0, size, size);
  c.fillStyle = '#1a2a3b'; c.fillRect(0, size - 44, size, 44); c.fillStyle = '#2b4259'; c.fillRect(0, 0, size, 26); c.fillStyle = '#16232f'; c.fillRect(0, 26, size, 3); c.fillRect(0, size - 47, size, 3);
  const x = 46, y = 70, w = size - 92, h = size - 170;
  c.fillStyle = '#263d54'; c.fillRect(x, y, w, h);
  c.lineWidth = 5; c.strokeStyle = '#162430'; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y); c.lineTo(x + w, y); c.stroke();
  c.strokeStyle = '#3a5672'; c.beginPath(); c.moveTo(x + w, y); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.stroke();
  c.lineWidth = 2; c.strokeStyle = '#1b2b3c'; c.strokeRect(x + 22, y + 22, w - 44, h - 44);
  return canvas;
}

// Light through a window: six panes, soft at the edges.
function paneCanvas() {
  const [canvas, c] = makeCanvas(256, 384);
  c.fillStyle = '#000'; c.fillRect(0, 0, 256, 384); c.fillStyle = '#fff'; c.shadowColor = '#fff'; c.shadowBlur = 14;
  for (let col = 0; col < 2; col++) for (let row = 0; row < 3; row++) c.fillRect(22 + col * 112, 22 + row * 118, 100, 104);
  return canvas;
}

// The ceiling: limewashed plaster with the faint strokes of the brush in it, one even colour all over, a little
// darker into the corners and a little lighter over the lamp. It faces the floor, so the lamps and the sun never
// reach it directly: its picture carries the light that comes back off the room. One picture across the whole
// ceiling, nothing repeated; top of the picture is the wall behind the front player (+z), left is -x.
function ceilingCanvas(night) {
  const W = 1024, H = 960, [canvas, c] = makeCanvas(W, H), rng = seeded(night ? 808 : 404), { x: rx, z: rz } = ROOM;
  // The plaster itself first: the wash, and the limewash brush in it, long faint strokes, each a hand's sweep
  // (15 to 60 cm, a few cm wide), a little lighter or darker than the wash around them, crossing every way.
  c.fillStyle = '#eee9de'; c.fillRect(0, 0, W, H); c.lineCap = 'round';
  for (let n = 0; n < 1800; n++) {
    const x = rng() * W, y = rng() * H, a = rng() * Math.PI * 2, len = 30 + rng() * 90, bend = (rng() - .5) * 36;
    c.strokeStyle = rng() < .5 ? `rgba(255,255,255,${(.025 + rng() * .045).toFixed(3)})` : `rgba(150,140,124,${(.012 + rng() * .022).toFixed(3)})`;
    c.lineWidth = 4 + rng() * 12;
    c.beginPath(); c.moveTo(x, y);
    c.quadraticCurveTo(x + Math.cos(a) * len / 2 - Math.sin(a) * bend, y + Math.sin(a) * len / 2 + Math.cos(a) * bend, x + Math.cos(a) * len, y + Math.sin(a) * len);
    c.stroke();
  }
  // Then the light on it, on a coarse grid read back smoothly.
  const GW = 64, GH = 60, light = new Float32Array(GW * GH), spot = (x, z, cx, cz, r) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = -rx + i / (GW - 1) * rx * 2, z = rz - j / (GH - 1) * rz * 2, edge = Math.min(rx - Math.abs(x), rz - Math.abs(z));
    const k = (night ? .74 : .88) + .1 * spot(x, z, 0, 0, 34);
    light[j * GW + i] = k * (1 - .16 * Math.exp(-edge / 6));
  }
  // A faint mottle (cells of about 2 cm, smoothed) and a fine grain.
  const MW = 240, MH = 225, mottle = Float32Array.from({ length: MW * MH }, () => .98 + rng() * .04);
  const sample = (grid, gw, gh, u, v) => { const x = u * (gw - 1), y = v * (gh - 1), i = Math.min(gw - 2, x | 0), j = Math.min(gh - 2, y | 0), fx = x - i, fy = y - j; return (grid[j * gw + i] * (1 - fx) + grid[j * gw + i + 1] * fx) * (1 - fy) + (grid[(j + 1) * gw + i] * (1 - fx) + grid[(j + 1) * gw + i + 1] * fx) * fy; };
  const [tr, tg, tb] = night ? [1.02, .95, .86] : [1, 1, 1], image = c.getImageData(0, 0, W, H), data = image.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1), v = y / (H - 1), k = sample(light, GW, GH, u, v) * sample(mottle, MW, MH, u, v) * (.975 + rng() * .05), o = (y * W + x) * 4;
    data[o] = Math.min(255, data[o] * k * tr); data[o + 1] = Math.min(255, data[o + 1] * k * tg); data[o + 2] = Math.min(255, data[o + 2] * k * tb);
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

// A tulip tea glass on its saucer, with a spoon and two sugar cubes, or a Turkish coffee cup on its saucer with a
// piece of lokum: what each player drinks at the table. setLevel(0..1) fills or empties it.
const GLASS = [[0, 0], [.55, 0], [.7, .22], [.75, .6], [.63, 1.05], [.5, 1.45], [.55, 1.9], [.7, 2.28], [.74, 2.42]];
// The insides of the modelled glass and cup (tools/build_tableset.py prints them): radius, height.
const GLASS_INSIDE = [[0, .19], [.3, .194], [.627, .256], [.64, .349], [.651, .501], [.65, .647], [.634, .797], [.6, .957], [.557, 1.124], [.512, 1.292], [.479, 1.437], [.464, 1.593], [.474, 1.766], [.502, 1.946], [.542, 2.128], [.587, 2.304], [.632, 2.458], [.674, 2.585]];
const CUP_INSIDE = [[0, .142], [.56, .16], [.59, .195], [.642, .271], [.68, .367], [.709, .489], [.728, .624], [.737, .772], [.742, .937], [.744, 1.119], [.749, 1.275], [.756, 1.403], [.764, 1.493], [.773, 1.543]];
const CUP = [[0, .15], [.56, .16], [.7, .5], [.74, 1.2], [.77, 1.55]];
// Gilt that reads as gold even where the glass reflects a dark room.
const gold = table => table.standard('#e3c06e', { metalness: .65, roughness: .35 });
// Steam while the drink is hot: three soft wisps that rise in turn, drifting, widening and thinning as they go
// (scene.js moves them). They live on their own layer, which the ambient-occlusion pass leaves out, so their
// flat sprites never print a rectangle into the shading behind them.
export const STEAM_LAYER = 1;
function wispCanvas(seed) {
  const [canvas, c] = makeCanvas(128, 256), rng = seeded(seed), phase = rng() * 6;
  // Puffs along a wavering line, small and dense at the foot, wider and fainter above; nothing within a few
  // pixels of the edge, so the sprite's own outline can never show.
  for (let k = 0; k < 70; k++) {
    const t = k / 69, y = 236 - t * 200, r = 9 + t * 22, x = 64 + Math.sin(t * 5.2 + phase) * 16 * t + (rng() - .5) * 8 * t;
    const g = c.createRadialGradient(x, y, 0, x, y, r), a = (.07 + rng() * .05) * Math.sin(Math.min(1, t * 3) * PI / 2) * (1 - t * .55);
    g.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, PI * 2); c.fill();
  }
  return canvas;
}
function steamSprite(table, height) {
  const steam = new THREE.Group(); steam.position.y = height; steam.userData.rise = height;
  for (let i = 0; i < 3; i++) {
    const map = table.texture('wisp:' + (i % 2), () => wispCanvas(31 + i % 2 * 17));
    const wisp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: 0, depthWrite: false }));
    wisp.center.set(.5, 0); wisp.scale.set(1, 2, 1); wisp.layers.set(STEAM_LAYER); wisp.userData.ownMaterial = true;
    steam.add(wisp);
  }
  return steam;
}
export function teaGlass(table) {
  const group = new THREE.Group(), glass = new THREE.Group(); group.add(glass);
  const porcelain = table.physical('#f6f2e8', { roughness: .22, clearcoat: .7 }), steel = table.standard('#c9ccd0', { metalness: .9, roughness: .28 });
  glass.position.y = .09;
  // The modelled glass is a solid with an inside and an outside, so only the faces turned to the camera are drawn.
  const clear = side => table.material('teaGlass' + side, () => new THREE.MeshPhysicalMaterial({ color: '#eaf3f5', transparent: true, opacity: .34, roughness: .02, clearcoat: 1, side, depthWrite: false }));
  const gilt = gold(table);
  const saucer = model('TeaSaucer', name => name === 'Gold' ? gilt : null), blown = saucer && model('TeaGlass', name => name === 'Glass' ? clear(THREE.FrontSide) : name === 'Gold' ? gilt : null, false);
  // The tea stands a little below the gilt band, as it is poured in a tea house.
  const [inside, shrink, foot, full] = blown ? [GLASS_INSIDE, .985, .2, 2.3] : [GLASS, .93, .05, 1.82];
  if (blown) {
    group.add(saucer); glass.add(blown);
    blown.traverse(node => { if (node.isMesh && node.material.transparent) node.renderOrder = 3; });
  } else {
    table.lathe(group, [[0, 0], [1.2, 0], [1.46, .14], [1.52, .24], [1.42, .22], [1.15, .1], [0, .08]], porcelain, [0, 0, 0], 40);
    const rim = table.shape(group, 'TorusGeometry', [1.38, .035, 6, 40], table.standard('#b3352b', { roughness: .4 }), [0, .2, 0]); rim.rotation.x = PI / 2; rim.castShadow = false;
    const shell = table.lathe(glass, GLASS, clear(THREE.DoubleSide), [0, 0, 0], 36);
    shell.castShadow = false; shell.renderOrder = 3;
    const spoon = new THREE.Group(); spoon.position.set(1.02, .2, .1); spoon.rotation.y = .5; group.add(spoon);
    table.rbox(spoon, [.07, .03, 1.2], steel, [0, 0, 0], .012); table.sphere(spoon, .14, steel, [0, 0, .66], [1, .3, 1.5]);
    for (const [x, z, turn] of [[-.95, .55, .3], [-1.1, .22, 1]]) table.rbox(group, [.22, .2, .22], porcelain, [x, .26, z], .03).rotation.y = turn;
    const lip = table.shape(glass, 'TorusGeometry', [.74, .028, 6, 36], table.physical('#ffffff', { roughness: .05, clearcoat: 1 }), [0, 2.42, 0]); lip.rotation.x = PI / 2; lip.castShadow = false;
  }
  // Clear tulip-red tea: the glass and the table show through it, and it glows a little where light passes
  // through. It is drawn before the glass round it, and casts no shadow of its own.
  const tea = table.material('tea', () => new THREE.MeshPhysicalMaterial({ color: '#a8380f', transparent: true, opacity: .72, roughness: .04, clearcoat: 1, clearcoatRoughness: .02, emissive: '#c4470f', emissiveIntensity: .28, depthWrite: false }));
  const liquid = new THREE.Mesh(new THREE.BufferGeometry(), tea); liquid.castShadow = false; liquid.renderOrder = 2; glass.add(liquid);
  // The tea follows the inside of the glass up to its surface.
  const setLevel = level => {
    const step = Math.round(Math.max(0, Math.min(1, level)) * 12);
    liquid.visible = step > 0;
    if (!step) return;
    liquid.geometry = table.geometry('tea' + (blown ? 'blown' : '') + step, () => {
      const top = foot + step / 12 * (full - foot), points = [new THREE.Vector2(0, foot)];
      for (let i = 1; i < inside.length; i++) {
        const [r0, y0] = inside[i - 1], [r1, y1] = inside[i];
        if (y1 <= top) { points.push(new THREE.Vector2(r1 * shrink, Math.max(foot, y1))); continue; }
        const k = (top - y0) / (y1 - y0 || 1); points.push(new THREE.Vector2((r0 + (r1 - r0) * k) * shrink, top)); break;
      }
      points.push(new THREE.Vector2(0, top));
      return new THREE.LatheGeometry(points, 32);
    });
  };
  const steam = steamSprite(table, 3.5); glass.add(steam);
  // The glass is drawn a little smaller than life, to sit with the game's small notes and deeds.
  group.scale.setScalar(.62); setLevel(1);
  return { kind: 'tea', group, glass, steam, setLevel, rest: .09 };
}

// The top of a Turkish coffee: a caramel foam of tiny bubbles when it arrives, dark coffee with a ring of foam once
// it has been sipped, and the thick grounds left at the bottom of the cup.
function coffeeCanvas(kind) {
  const [canvas, c] = makeCanvas(256, 256), rng = seeded(kind === 'foam' ? 41 : kind === 'sipped' ? 77 : 13);
  const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  const stops = { foam: ['#c3946a', '#b7875c', '#94623f', '#6e452b'], sipped: ['#3a2114', '#40261a', '#5d3a25', '#8a5c3b'], grounds: ['#2a1810', '#2e1b12', '#33200f', '#3d2716'] }[kind];
  stops.forEach((color, i) => g.addColorStop([0, .62, .93, 1][i], color));
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  const count = kind === 'foam' ? 1400 : kind === 'sipped' ? 700 : 900;
  for (let i = 0; i < count; i++) {
    const a = rng() * PI * 2, r = kind === 'sipped' ? 128 * (1 - Math.pow(rng(), 2.2) * .38) : 126 * Math.sqrt(rng()), x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
    const size = kind === 'grounds' ? .6 + rng() * 1.4 : .5 + rng() * (kind === 'foam' ? 2.2 : 1.6);
    c.fillStyle = kind === 'grounds' ? `rgba(${rng() < .5 ? '78,52,33' : '18,10,6'},${.3 + rng() * .4})` : rng() < .82 ? `rgba(236,206,166,${.18 + rng() * .4})` : `rgba(84,50,28,${.25 + rng() * .3})`;
    c.beginPath(); c.arc(x, y, size, 0, PI * 2); c.fill();
  }
  return canvas;
}
export function coffeeCup(table) {
  const group = new THREE.Group(), cup = new THREE.Group(); group.add(cup);
  const gilt = gold(table), made = model('CoffeeSaucer', name => name === 'Gold' ? gilt : null), shell = made && model('CoffeeCup', name => name === 'Gold' ? gilt : null);
  // The handle turns toward the drinker's right hand; the lokum on the saucer goes round with it.
  const turn = 2.36;
  if (shell) {
    made.rotation.y = turn; group.add(made); shell.rotation.y = turn; cup.add(shell); cup.position.y = .07;
  } else {
    const porcelain = table.physical('#f6f2e8', { roughness: .2, clearcoat: .8 }), cobalt = table.physical('#1f3f8f', { roughness: .25, clearcoat: .8 });
    table.lathe(group, [[0, 0], [1.2, 0], [1.48, .2], [1.52, .26], [1.4, .24], [1, .12], [0, .1]], porcelain, [0, 0, 0], 40);
    table.lathe(cup, [[0, 0], [.55, 0], [.6, .1], [.76, .5], [.79, 1.2], [.82, 1.55], [.77, 1.55], [.74, 1.2], [.7, .5], [.56, .16], [0, .15]], porcelain, [0, 0, 0], 36);
    table.cylinder(cup, [.797, .787, .5, 36, 1, true], cobalt, [0, 1, 0]);
    const handle = table.shape(cup, 'TorusGeometry', [.3, .07, 8, 16, PI], porcelain, [.72 * Math.cos(turn), .95, -.72 * Math.sin(turn)]); handle.rotation.set(0, turn, -PI / 2);
    cup.position.y = .1;
  }
  const inside = shell ? CUP_INSIDE : CUP, low = .34, full = 1.42;
  const radius = y => { for (let i = 2; i < inside.length; i++) if (inside[i][1] >= y) { const [r0, y0] = inside[i - 1], [r1, y1] = inside[i], k = Math.max(0, (y - y0) / (y1 - y0 || 1)); return r0 + (r1 - r0) * k; } return inside[inside.length - 1][0]; };
  const look = kind => table.material('coffee:' + kind, () => new THREE.MeshPhysicalMaterial({ map: table.texture('coffee:' + kind, () => coffeeCanvas(kind)), roughness: kind === 'sipped' ? .12 : kind === 'foam' ? .5 : .9, clearcoat: kind === 'sipped' ? 1 : 0 }));
  const surface = new THREE.Mesh(table.geometry('coffeeTop', () => new THREE.CircleGeometry(1, 40).rotateX(-PI / 2)), look('foam')); surface.castShadow = false; surface.receiveShadow = true; cup.add(surface);
  // Only the top of the coffee shows in an opaque cup: it sinks a little with every sip, down to the grounds.
  const setLevel = level => {
    const k = Math.max(0, Math.min(1, level)), y = low + (full - low) * k, r = radius(y) * .985;
    surface.material = look(k >= .99 ? 'foam' : k > .01 ? 'sipped' : 'grounds');
    surface.position.y = y; surface.scale.set(r, 1, r);
  };
  const steam = steamSprite(table, 2.7); cup.add(steam);
  group.scale.setScalar(.62); setLevel(1);
  return { kind: 'coffee', group, glass: cup, steam, setLevel, rest: cup.position.y };
}
// The drink at a player's place: 'tea' or 'coffee'.
export const drinkSet = (table, kind) => kind === 'coffee' ? coffeeCup(table) : teaGlass(table);

// The room and its table. kind is the tabletop (walnut, oak, felt, linen or midnight cloth); night switches
// the view outside, the lamps and the light through the windows; plain keeps the view to the sky and the sea.
// Returns the view outside, which the scene updates every frame.
export function buildRoom(table, group, { kind, night, plain, woodCanvas, noiseCanvas }) {
  const { half, top, floor } = TABLE, size = half * 2, ground = -floor, rng = seeded(1923);
  const flat = (w, h, material, position, turn = 0, tilt = 0) => { const mesh = table.mesh(group, table.geometry('plane' + w + ':' + h, () => new THREE.PlaneGeometry(w, h)), material, position, false); mesh.rotation.set(tilt, turn, 0); return mesh; };
  const still = mesh => { mesh.castShadow = false; return mesh; };
  // A Blender model (models.js) if it has arrived: placed, turned, and given the room's own materials by name.
  const place = (name, position, turn = 0, swap = {}, shadow = true) => {
    const made = model(name, material => swap[material] || null, shadow);
    if (made) { made.position.set(...position); made.rotation.y = turn; group.add(made); }
    return made;
  };

  // The table: a cloth top is let into a wooden rim; four tapered legs with brass feet.
  const cloth = kind !== 'walnut' && kind !== 'oak', frame = cloth || kind === 'walnut' ? 'walnut' : 'oak';
  const map = table.texture('table:' + kind, () => woodCanvas(kind));
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(cloth ? 1.1 : .55, cloth ? 1.1 : .55);
  const grain = table.texture('grain', () => noiseCanvas(256, .5), false);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(7, 7);
  const wood = table.physical(frame === 'oak' ? '#a87d52' : '#553623', { roughness: .42, clearcoat: .5, clearcoatRoughness: .3 }), brass = table.standard('#c9a24a', { metalness: .9, roughness: .3 });
  const made = place('Table', [0, 0, 0], 0, { TableWood: wood, Brass: brass });
  if (!made) table.rbox(group, [size, top, size], wood, [0, -top / 2 - .004, 0], .16);
  const inset = cloth ? 1 : .12;
  flat(size - inset * 2, size - inset * 2, table.material('table:' + kind, () => new THREE.MeshPhysicalMaterial({ map, roughness: cloth ? .95 : .5, clearcoat: cloth ? 0 : .35, clearcoatRoughness: .4, bumpMap: grain, bumpScale: cloth ? .9 : .25, sheen: cloth ? .6 : 0, sheenColor: new THREE.Color(kind === 'felt' ? '#5b9a8c' : kind === 'linen' ? '#fff4dc' : '#4a6a9c') })), [0, 0, 0], 0, -PI / 2);
  if (!made) table.shape(group, 'BoxGeometry', [size - 2.6, 1.8, size - 2.6], wood, [0, -top - .9, 0]);
  if (!made) for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const leg = table.cylinder(group, [.85, .5, floor - top - 1, 20], wood, [x * (half - 1.7), -top - (floor - top - 1) / 2, z * (half - 1.7)]);
    leg.rotation.y = PI / 4; table.cylinder(group, [.56, .62, 1, 20], brass, [x * (half - 1.7), ground + .5, z * (half - 1.7)]);
  }

  // Floor and carpet.
  const boards = table.texture('parquet', parquetCanvas); boards.wrapS = boards.wrapT = THREE.RepeatWrapping; boards.repeat.set(3, 3);
  flat(163.2, 163.2, table.material('parquet', () => new THREE.MeshPhysicalMaterial({ map: boards, bumpMap: boards, bumpScale: .5, roughness: .38, clearcoat: .55, clearcoatRoughness: .3 })), [0, ground, 0], 0, -PI / 2);
  flat(72, 54, table.material('carpet', () => new THREE.MeshStandardMaterial({ map: table.texture('carpet', carpetCanvas), roughness: 1, alphaTest: .5, transparent: false })), [0, ground + .06, 0], 0, -PI / 2);

  // Walls: plaster above, painted panelling below. Each is a single sheet facing into the room, so a camera
  // that has stepped outside looks straight through it.
  const plaster = table.texture('plaster', () => noiseCanvas(256, .07, [232, 224, 208])); plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping; plaster.repeat.set(5, 3);
  const wall = table.material('plaster', () => new THREE.MeshStandardMaterial({ map: plaster, roughness: .95 }));
  const { x: rx, z: rz, ceiling, rail } = ROOM, upper = ceiling - rail, lower = rail - ground;
  const panels = length => { const texture = table.texture('panel:' + length, panelCanvas); texture.wrapS = THREE.RepeatWrapping; texture.repeat.set(Math.round(length / 13), 1); return table.material('panel:' + length, () => new THREE.MeshPhysicalMaterial({ map: texture, roughness: .45, clearcoat: .35, clearcoatRoughness: .4 })); };
  // The wainscot: moulded bays from Blender, all four walls in one instanced mesh, or a painted sheet.
  // The left-hand wall has the door in it: the panelling stops against the casing's back band and plinth blocks,
  // the plaster at the opening and goes on above it. Beside the door the plaster runs down behind the panelling
  // too, so nothing of the world outside shows where they meet. Each run: where its middle is, which way it faces, how long it is, and whether
  // it is plastered above (the window wall is plastered round the windows further down).
  const { z: dz, width: dw, height: dh } = DOOR, near = dz - dw / 2 - 2.36, far = dz + dw / 2 + 2.36, lintel = ground + dh;
  const bays = modelMeshes('WallPanel'), runs = [[-rx, (near - rz) / 2, PI / 2, near + rz, false], [-rx, (far + rz) / 2, PI / 2, rz - far, false], [rx, 0, -PI / 2, rz * 2, true], [0, rz, PI, rx * 2, true], [0, -rz, 0, rx * 2, false]];
  const spots = [];
  for (const [x, z, turn, length, plastered] of runs) {
    if (!bays.length) flat(length, lower, panels(length), [x, ground + lower / 2, z], turn);
    else { const count = Math.max(1, Math.round(length / 12.4)), stretch = length / count / 12.4; for (let i = 0; i < count; i++) { const along = (i + .5) * length / count - length / 2; spots.push([x + Math.cos(turn) * along, z - Math.sin(turn) * along, turn, stretch]); } }
    if (plastered) flat(length, upper, wall, [x, rail + upper / 2, z], turn);
  }
  const foot = bays.length ? ground : rail;
  for (const [from, to] of [[-rz, dz - dw / 2], [dz + dw / 2, rz]]) flat(to - from, ceiling - foot, wall, [-rx, (ceiling + foot) / 2, (from + to) / 2], PI / 2);
  flat(dw, ceiling - lintel, wall, [-rx, (ceiling + lintel) / 2, dz], PI / 2);
  if (bays.length) {
    const dummy = new THREE.Object3D(), bayMaterial = table.physical('#22364a', { roughness: .45, clearcoat: .35, clearcoatRoughness: .4 });
    for (const part of bays) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.name === 'Panel' ? bayMaterial : part.material, spots.length);
      spots.forEach(([x, z, turn, stretch], i) => { dummy.position.set(x, ground, z); dummy.rotation.set(0, turn, 0); dummy.scale.set(stretch, lower / 20, 1); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
      mesh.receiveShadow = true; group.add(mesh);
    }
  }
  // The ceiling, with a crown moulding round the walls, a moulded panel and a plaster rose round the lamp.
  const lime = table.texture('ceiling:' + night, () => ceilingCanvas(night));
  flat(rx * 2, rz * 2, table.material('ceiling:' + night, () => new THREE.MeshStandardMaterial({ map: lime, emissiveMap: lime, emissive: '#ffffff', emissiveIntensity: night ? .62 : .86, roughness: .95 })), [0, ceiling, 0], 0, PI / 2);
  const stucco = table.material('stucco:' + night, () => new THREE.MeshStandardMaterial({ color: '#f3eee3', roughness: .6, emissive: night ? '#f0d8b4' : '#f3eee3', emissiveIntensity: night ? .2 : .4 }));
  for (const name of ['Cornice', 'CeilingFrame', 'CeilingRose']) place(name, [0, ceiling, 0], 0, { CeilingPaint: stucco }, false);
  // The window wall: plaster between and above three tall windows.
  const { centres, width, top: head } = WINDOWS, tall = head - rail, edges = [-rx, ...centres.flatMap(x => [x - width / 2, x + width / 2]), rx];
  for (let i = 0; i < edges.length; i += 2) flat(edges[i + 1] - edges[i], tall, wall, [(edges[i] + edges[i + 1]) / 2, rail + tall / 2, -rz]);
  flat(rx * 2, ceiling - head, wall, [0, (ceiling + head) / 2, -rz]);
  const paint = table.physical('#f1ece0', { roughness: .35, clearcoat: .4 }), linen = table.material('curtain', () => new THREE.MeshStandardMaterial({ color: '#ebe2cf', roughness: .95, side: THREE.DoubleSide }));
  const pane = table.material('pane', () => new THREE.MeshPhysicalMaterial({ color: '#dcebf0', transparent: true, opacity: .12, roughness: .04, depthWrite: false }));
  const drape = table.geometry('drape', () => { const geometry = new THREE.PlaneGeometry(6.4, tall + 6, 24, 1), position = geometry.attributes.position; for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(position.getX(i) * 4.2) * .55); geometry.computeVertexNormals(); return geometry; });
  for (const cx of centres) {
    // The modelled window brings its casing, sash, glass, curtains and rod.
    const unit = place('WindowUnit', [cx, rail, -rz], 0, { Paint: paint, Linen: linen, Pane: pane, Brass: brass }, false);
    if (unit) { unit.traverse(node => { if (node.isMesh && node.material === pane) node.renderOrder = 1; }); continue; }
    for (const side of [-1, 1]) still(table.shape(group, 'BoxGeometry', [1.3, tall, 2.6], paint, [cx + side * (width / 2 + .3), rail + tall / 2, -rz]));
    still(table.shape(group, 'BoxGeometry', [width + 3.4, 1.3, 2.6], paint, [cx, head + .3, -rz]));
    still(table.shape(group, 'BoxGeometry', [width + 5, 1, 5], paint, [cx, rail - .1, -rz + 1.2]));
    still(table.shape(group, 'BoxGeometry', [.8, tall, 1], paint, [cx, rail + tall / 2, -rz - .4]));
    for (const k of [1, 2]) still(table.shape(group, 'BoxGeometry', [width, .8, 1], paint, [cx, rail + tall * k / 3, -rz - .4]));
    flat(width, tall, pane, [cx, rail + tall / 2, -rz - .7]).renderOrder = 1;
    // Curtains drawn back to either side, on a brass rod.
    for (const side of [-1, 1]) still(table.mesh(group, drape, linen, [cx + side * (width / 2 + 2.6), rail + tall / 2 + 1, -rz + 2.4]));
    const rod = still(table.cylinder(group, [.22, .22, width + 14, 12], brass, [cx, head + 3.4, -rz + 2.4])); rod.rotation.z = PI / 2;
  }
  // Outside: the Bosphorus and the Asian shore, in 3D, moving.
  const outside = buildOutside(table, group, { night, plain });
  // Light falls through the windows across the floor.
  const beam = table.material('beam:' + night, () => new THREE.MeshBasicMaterial({ map: table.texture('pane', paneCanvas), color: night ? '#6f86c4' : '#ffe9c2', transparent: true, opacity: night ? .1 : .34, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  for (const cx of centres) {
    const geometry = new THREE.BufferGeometry(), near = -rz + 3, far = -rz + 41, lean = 15, y = ground + .1;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([cx - 11, y, near, cx + 11, y, near, cx + 11 + lean, y, far, cx - 11 + lean, y, far], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); geometry.setIndex([0, 2, 1, 0, 3, 2]);
    const patch = new THREE.Mesh(geometry, beam); patch.renderOrder = 2; patch.userData.ownGeometry = true; group.add(patch);
  }

  // The lamp over the table: a brass rod and shade, with an opal glass that glows.
  const glow = (color, strength) => table.material('glow' + color + strength, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength, roughness: .6 }));
  const shade = table.material('shade', () => new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: .9, roughness: .3, side: THREE.DoubleSide }));
  if (!place('PendantLamp', [0, 0, 0], 0, { Brass: brass, BrassShade: shade, LampOpal: glow('#fff0d2', 2.2) }, false)) {
    still(table.cylinder(group, [.14, .14, ceiling - 27, 10], brass, [0, (ceiling + 27) / 2, 0])); still(table.cylinder(group, [1.6, 2, .5, 28], brass, [0, ceiling - .25, 0]));
    still(table.lathe(group, [[.3, 3.4], [1.1, 3.1], [3.4, 1.1], [4.9, 0], [5, .16], [3.6, 1.4], [1.3, 3.4]], shade, [0, 24.2, 0], 48));
    const opal = still(table.cylinder(group, [4.2, 4.2, .2, 40], glow('#fff0d2', 2.2), [0, 24.5, 0])); opal.receiveShadow = false;
  }

  // The sideboard along the right-hand wall, with the tea things on a brass tray.
  const dark = table.physical('#4a2f1f', { roughness: .4, clearcoat: .5, clearcoatRoughness: .3 }), sx = rx - 5.6, sz = -8, deckY = ground + 20.6;
  if (!place('Sideboard', [sx, ground, sz], -PI / 2, { DarkWood: dark, Brass: brass })) {
    table.rbox(group, [9.4, 16.4, 37], dark, [sx, ground + 11.2, sz], .2); table.rbox(group, [10.6, .9, 38.4], dark, [sx, deckY - .45, sz], .15);
    for (const z of [-16.5, 16.5]) for (const x of [-3.6, 3.6]) table.cylinder(group, [.5, .35, 3, 12], dark, [sx + x, ground + 1.5, sz + z]);
    for (let i = 0; i < 4; i++) { table.rbox(group, [.4, 12.6, 7.9], dark, [sx - 4.8, ground + 11.2, sz - 13.2 + i * 8.8], .12); still(table.sphere(group, .32, brass, [sx - 5.2, ground + 12.4, sz - 13.2 + i * 8.8 + (i % 2 ? -3 : 3)])); }
  }
  // The double teapot on its brass tray.
  if (!place('TeaTray', [sx, deckY, sz + 4], 0, { Brass: brass }, false)) still(table.cylinder(group, [5.4, 5.4, .16, 40], brass, [sx, deckY + .08, sz + 4]));
  const pot = table.physical('#b9bcc2', { metalness: .85, roughness: .22, clearcoat: .3 });
  const kettle = (y, s) => { table.lathe(group, [[0, 0], [2.2 * s, 0], [2.7 * s, 1.1 * s], [2.5 * s, 2.6 * s], [1.5 * s, 3.3 * s], [0, 3.3 * s]], pot, [sx + .4, y, sz + 5.4], 32); const spout = table.cylinder(group, [.22 * s, .46 * s, 2.6 * s, 10], pot, [sx + .4, y + 2.1 * s, sz + 5.4 + 2.9 * s]); spout.rotation.x = .9; const handle = table.shape(group, 'TorusGeometry', [1.25 * s, .17 * s, 8, 20, PI], pot, [sx + .4, y + 1.9 * s, sz + 5.4 - 2.4 * s]); handle.rotation.set(0, PI / 2, PI / 2); table.sphere(group, .32 * s, table.standard('#1c1c1e', { roughness: .5 }), [sx + .4, y + 3.5 * s, sz + 5.4]); };
  if (!place('Teapot', [sx + .4, deckY + .16, sz + 5.4], -PI / 2, { Steel: pot })) { kettle(deckY + .16, 1); kettle(deckY + 3.46, .68); }
  for (const [x, z] of [[-2.6, 1.4], [-.4, .6], [2.4, 1.6]]) { const glass = teaGlass(table); glass.group.position.set(sx + x, deckY + .16, sz + z); glass.steam.visible = false; group.add(glass.group); }
  // Above it, a framed map of the city: the board's map printed whole on its own sheet (scene.js, wallMap).
  const print = table.wallMap?.();
  if (print) {
    const framed = place('PictureFrame', [rx, 22, sz], -PI / 2, { DarkWood: dark });
    if (!framed) table.rbox(group, [.9, 25, 25], dark, [rx - .5, 22, sz], .12);
    flat(21.5, 21.5, table.material('wallmap', () => new THREE.MeshStandardMaterial({ map: print, roughness: .6 })), [framed ? rx - .3 : rx - 1, 22, sz], -PI / 2);
  }

  // The bookcase on the left-hand wall.
  const bx = -rx + 4.6, bz = -6, shelves = 5, bay = 8.6;
  if (!place('Bookcase', [bx, ground, bz], PI / 2, { DarkWood: dark })) {
    table.rbox(group, [8.4, 1, 36], dark, [bx, ground + .5, bz], .1); table.rbox(group, [8.4, 1, 36], dark, [bx, ground + shelves * bay + 1.5, bz], .1);
    for (const z of [-17.6, 17.6]) table.rbox(group, [8.4, shelves * bay + 2, .9], dark, [bx, ground + (shelves * bay + 2) / 2, bz + z], .1);
    still(table.shape(group, 'BoxGeometry', [.4, shelves * bay + 1, 35], dark, [bx - 3.9, ground + (shelves * bay + 2) / 2, bz]));
    for (let i = 1; i < shelves; i++) table.shape(group, 'BoxGeometry', [7.8, .6, 34.4], dark, [bx, ground + 1 + i * bay, bz]);
  }
  const cloths = ['#7b2a22', '#1d2c44', '#2f6b66', '#c08a3c', '#e3d5b4', '#4d5a3a', '#6b4a2f', '#8c8577', '#35405e'], spines = [];
  for (let shelf = 0; shelf < shelves; shelf++) for (let z = -16.6; z < 16;) {
    const thick = .7 + rng() * 1.2, tallness = 5 + rng() * 2.6, deep = 4.6 + rng() * 1.6;
    if (rng() > .9) { z += 2 + rng() * 3; continue; }
    spines.push({ z: z + thick / 2, thick, tallness, deep, y: ground + 1.3 + shelf * bay + (shelf ? 0 : -.3), color: cloths[Math.floor(rng() * cloths.length)] }); z += thick + .05;
  }
  const dummy = new THREE.Object3D(), tint = new THREE.Color(), cover = table.standard('#ffffff', { roughness: .85 });
  if (modelMeshes('Book_A').length) {
    // Three bindings from Blender, dealt along the shelves, each part one instanced mesh; spines face the room.
    ['A', 'B', 'C'].forEach((kind, k) => {
      const shelf = spines.filter((_, i) => i % 3 === k);
      for (const part of modelMeshes('Book_' + kind)) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.name === 'BookCover' ? cover : part.material, shelf.length);
        shelf.forEach((book, i) => { dummy.position.set(bx + 3.3 - book.deep / 2, book.y + book.tallness / 2, bz + book.z); dummy.rotation.set(0, PI / 2, 0); dummy.scale.set(book.thick, book.tallness, book.deep); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); if (part.name === 'BookCover') mesh.setColorAt(i, tint.set(book.color)); });
        mesh.receiveShadow = true; group.add(mesh);
      }
    });
  } else {
    const books = new THREE.InstancedMesh(table.geometry('unitBox', () => new THREE.BoxGeometry(1, 1, 1)), cover, spines.length);
    spines.forEach((book, i) => { dummy.position.set(bx + 3.3 - book.deep / 2, book.y + book.tallness / 2, bz + book.z); dummy.scale.set(book.deep, book.tallness, book.thick); dummy.updateMatrix(); books.setMatrixAt(i, dummy.matrix); books.setColorAt(i, tint.set(book.color)); });
    books.receiveShadow = true; group.add(books);
  }

  // The door out of the room, in the left-hand wall: walnut in a painted casing. It does not open; behind the leaf
  // there is a dark backing, so no chink of the world outside shows round it.
  if (!place('Door', [-rx, ground, dz], PI / 2, { DarkWood: dark, Paint: paint, Brass: brass })) {
    table.rbox(group, [.8, dh, dw - .2], dark, [-rx - .6, ground + dh / 2, dz], .1);
    for (const side of [-1, 1]) still(table.shape(group, 'BoxGeometry', [.6, dh + 2, 2], paint, [-rx + .3, ground + (dh + 2) / 2, dz + side * (dw / 2 + 1)]));
    still(table.shape(group, 'BoxGeometry', [.6, 2, dw + 4], paint, [-rx + .3, lintel + 1, dz]));
    still(table.sphere(group, .45, brass, [-rx, ground + 22, dz - dw / 2 + 2.2]));
  }
  flat(dw, dh, table.standard('#1b1410', { roughness: 1 }), [-rx - 1.45, ground + dh / 2, dz], PI / 2);
  // A bentwood coat stand in the corner beside it, with a fez on top.
  place('CoatStand', [-rx + 5, ground, rz - 5], .4, { Brass: brass });

  // Paintings: the game's own gouache views of the city (assets/art), framed.
  for (const [name, key, from, [x, y, z], turn] of PAINTINGS) {
    // A frame from the .glb maps its picture the glTF way up; the plain stand-in is a three.js plane.
    const [w, h] = FRAMES[name], framed = hasModel(name), share = Math.min(1, w / h / (16 / 9)), id = `art:${key}:${share}:${from}:${framed}`;
    if (!table.textures.has(id)) {
      const picture = new THREE.TextureLoader().load(new URL(`./assets/art/${key}.webp`, import.meta.url).href, () => table.requestFrame?.());
      picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 8; picture.flipY = !framed; picture.repeat.set(share, 1); picture.offset.set(from, 0);
      table.textures.set(id, picture);
    }
    const canvas = table.material('painting:' + id, () => new THREE.MeshPhysicalMaterial({ map: table.textures.get(id), roughness: .62, clearcoat: .3, clearcoatRoughness: .5 }));
    if (place(name, [x, y, z], turn, { Canvas: canvas, DarkWood: dark }, false)) continue;
    const out = [Math.sin(turn), Math.cos(turn)];
    still(table.mesh(group, table.geometry('frame' + w + ':' + h, () => new THREE.BoxGeometry(w + 3, h + 3, .6)), dark, [x + out[0] * .3, y, z + out[1] * .3])).rotation.y = turn;
    flat(w, h, canvas, [x + out[0] * .62, y, z + out[1] * .62], turn);
  }
  // Brass wall lights either side of the big painting, lit in the evening.
  const sconce = table.material('sconce' + night, () => new THREE.MeshStandardMaterial({ color: '#f6ead6', emissive: '#ffd9a6', emissiveIntensity: night ? 1.6 : .35, roughness: .5 }));
  for (const x of [-23.5, 23.5]) place('WallSconce', [x, 25, rz], PI, { Brass: brass, SconceGlass: sconce }, false);

  // The coffee corner on the right-hand wall: a walnut cabinet with a marble top and Iznik tiles, a pan of hot
  // sand with two cezves brewing in it, a grinder and tins, cups on the shelf, more cezves on its hooks and two
  // coffees waiting on a tray. Its own x runs along the wall, its front faces into the room.
  const nook = new THREE.Group(); nook.position.set(rx - 5, ground, CORNER.z); nook.rotation.y = -PI / 2; group.add(nook);
  const gilt = gold(table), metals = { Brass: brass, Gold: gilt };
  const put = (name, [x, y, z], turn = 0, scale = 1, tilt = 0, shadow = true) => {
    const made = model(name, material => material === 'DarkWood' ? dark : metals[material] || null, shadow);
    if (made) { made.position.set(x, y, z); made.rotation.set(tilt, turn, 0); made.scale.setScalar(scale); nook.add(made); }
    return made;
  };
  const coffee = (x, y, z, turn) => { if (put('CoffeeSaucer', [x, y, z], turn, 1, 0, false)) put('CoffeeCup', [x, y + .07, z], turn, 1, 0, false); };
  if (put('CoffeeCorner', [0, 0, 0])) {
    const counter = 22.55, shelf = 40.55;
    put('SandStove', [-9, counter, .6]);
    put('Cezve', [-10.4, counter + 2.55, .1], 2.4); put('Cezve', [-7.4, counter + 2.6, 1.5], -2.5, .85);
    put('CoffeeGrinder', [11.6, counter, -1.2], .6);
    put('CoffeeTin', [8, counter, -2.6], .3); put('CoffeeTin', [5.3, counter, -3], -.5, .75);
    put('TeaTray', [1.5, counter, 1.4], 0, .75, 0, false);
    coffee(-.2, counter + .12, 1.4, 1.9); coffee(3.2, counter + .12, 1.4, 2.6);
    // The cezves hang by the ends of their handles from three of the shelf's hooks.
    for (const [x, y, z, scale] of [[-9, 33.57, -1.85, 1.1], [-3, 34.24, -1.68, .95], [3, 34.91, -1.51, .8]]) put('Cezve', [x, y, z], 0, scale, 1.332, false);
    put('CoffeeTin', [0, shelf, -2.8], 0, 1.1, 0, false);
    for (const x of [-10, -5.5, 5.5, 10]) coffee(x, shelf, -2.6, 2.4 + x * .05);
  } else {
    table.rbox(nook, [30, 21.4, 10], dark, [0, 10.7, 0], .2);
    table.rbox(nook, [31.2, .9, 10.9], table.physical('#ece7df', { roughness: .2, clearcoat: .6 }), [0, 21.9, .3], .2);
    still(table.shape(nook, 'BoxGeometry', [28, 14, .2], table.physical('#e9eef5', { roughness: .15, clearcoat: .8 }), [0, 29.5, -4.9]));
  }

  // A plant in the corner by the windows.
  const px = -46, pz = -44, leaf = table.physical('#2f5d3a', { roughness: .5, clearcoat: .4 });
  const potted = place('Plant', [px, ground, pz]);
  if (!potted) table.lathe(group, [[0, 0], [3.4, 0], [4.6, 7.4], [4.9, 8], [4.2, 8], [0, 7.4]], table.standard('#a8583c', { roughness: .85 }), [px, ground, pz], 28);
  if (!potted) for (let i = 0; i < 15; i++) {
    const turn = i * 2.4, reach = 4 + (i % 5) * 1.5, lift = 9 + (i % 4) * 5.5 + i * .6;
    const stem = table.cylinder(group, [.1, .14, lift, 6], leaf, [px + Math.cos(turn) * reach * .35, ground + 7 + lift / 2, pz + Math.sin(turn) * reach * .35]); stem.rotation.set(Math.sin(turn) * .28, 0, -Math.cos(turn) * .28);
    const blade = table.sphere(group, 1, leaf, [px + Math.cos(turn) * reach, ground + 7.4 + lift, pz + Math.sin(turn) * reach], [3.6, .14, 2.3]); blade.rotation.set(Math.sin(turn) * .5, -turn, -.45);
  }

  // A standing lamp in the other corner, and the lights of the room.
  const lx = 46, lz = -44, shadeGlow = glow('#ffd9a6', night ? 1.5 : .5);
  const lampshade = table.material('lampshade' + night, () => new THREE.MeshStandardMaterial({ color: '#f1e3c4', emissive: '#ffcf8f', emissiveIntensity: night ? 1.1 : .3, roughness: .9, side: THREE.DoubleSide }));
  if (!place('StandingLamp', [lx, ground, lz], 0, { Brass: brass, LampShade: lampshade, LampBulb: shadeGlow })) {
    table.cylinder(group, [3.4, 3.8, .7, 28], brass, [lx, ground + .35, lz]); table.cylinder(group, [.22, .22, 36, 10], brass, [lx, ground + 18, lz]);
    still(table.lathe(group, [[2.4, 0], [4.6, -7], [4.75, -7], [2.55, 0]], lampshade, [lx, ground + 42, lz], 32));
    still(table.sphere(group, 1.1, shadeGlow, [lx, ground + 38, lz]));
  }
  // The standing lamp's light fades softly across the room and reaches every wall (no cut-off, which by night
  // left the far walls to the moon alone: half the room warm, half grey). By night the warm fill comes from
  // above, so it favours no wall, and the moonlight through the windows is faint.
  const corner = new THREE.PointLight('#ffc98a', night ? 7 : 1.6, 0, .5); corner.position.set(lx - 2, ground + 36, lz + 2); group.add(corner);
  const daylight = new THREE.DirectionalLight(night ? '#8fa6d8' : '#fff0d8', night ? .12 : 1.25); daylight.position.set(16, 30, -70); group.add(daylight);
  const bounce = new THREE.DirectionalLight(night ? '#ffd2a0' : '#f4ead8', night ? .3 : .5); bounce.position.set(...(night ? [8, 60, 10] : [-30, 20, 50])); group.add(bounce);
  return { outside };
}
