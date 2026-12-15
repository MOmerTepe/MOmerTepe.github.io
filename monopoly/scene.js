// Istanbul Exchange's 3D table, drawn with Three.js's WebGPU renderer (it falls back to WebGL 2).
// A framed board with a small city in its middle (see city.js), title deeds, banknotes, card decks and
// die-cast pieces fill the screen, and every game event is replayed in order from state.events.
// Three.js 0.186.1 (MIT) is vendored.
import * as THREE from 'three/webgpu';
import { pass, mrt, normalView, screenUV, builtinAOContext } from 'three/tsl';
import { ao } from './vendor/addons/GTAONode.js';
import { bloom } from './vendor/addons/BloomNode.js';
import { BOARD, GROUPS } from './board.js?v=20261213-24';
import { eventTimeline } from './graphics.js?v=20261213-24';
import { BLOB_COLORS, HATS, GLASSES, NECKWEAR, BADGES } from './cosmetics.js?v=20261213-24';
import { ARENA, MAP_FONTS, MAP_HALF, mapReady, paintMap, buildCity } from './city.js?v=20261213-24';
import { groundAt, normalAt, reliefGeometry, setRelief } from './terrain.js?v=20261213-24';
import { TABLE, ROOM, SIPS, STEAM_LAYER, buildRoom, drinkSet } from './room.js?v=20261213-24';
import { loadModels, model } from './models.js?v=20261213-24';

const PI = Math.PI, W = 12.2, HALF = W / 2, CORNER = 1.6, TOP = .1, DIE = .42, EDGE = HALF - CORNER / 2;
// The frame around the board: how wide it is, and how high its rail stands above the table.
const FRAME = .34, RAIL = .16;
const CARD = { w: 1.9, h: 1.2, t: .008 }, NOTE = { w: .86, h: .43 }, DEED = { w: .56, h: .8 };
const DECKS = { chance: { x: -2.75, z: -2.75, color: '#c9672a', en: 'OPPORTUNITY', tr: 'FIRSAT' }, community: { x: 2.75, z: 2.75, color: '#2f659f', en: 'CITY FUND', tr: 'ŞEHİR FONU' } };
// The banker's box stands square in the near right corner of the table, between the board and the table's edge.
const BANK = new THREE.Vector3(9, 0, 9.3), POT = new THREE.Vector3(-EDGE, TOP, -EDGE);
// The decks lie in the dashed outlines printed on the board, which run from the far left to the near right.
const DECK_YAW = -PI / 4;
// Where a player's tea glass or coffee cup stands, in their place's own coordinates.
const TEA_AT = new THREE.Vector3(-4.5, 0, -.45);
const DENOMS = [500, 100, 50, 20, 10, 5, 1];
const NOTE_COLORS = { 1: '#eeece3', 5: '#ebc2c5', 10: '#eedd96', 20: '#bad9ad', 50: '#a7c4e3', 100: '#e2cd9f', 500: '#ecad78' };
const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace", DISPLAY = "'Barlow Condensed', 'IBM Plex Sans', sans-serif";
const INK = '#24211c', PAPER = '#ede6d2', RED = '#9c2f25';
const SIM_HZ = 120;
// A throw is a lob from the roller's hand that lands in the dice arena, a little short of its middle.
const THROW = { up: 3.6, short: 1.3, spread: .7 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const ease = value => 1 - (1 - value) ** 3;
const smooth = value => value * value * (3 - 2 * value);
const spread = amount => (Math.random() - .5) * 2 * amount;
const sideOf = index => Math.floor((((index % 40) + 40) % 40) / 10);
// Rotation that turns a tile's local +z toward the board's outer edge.
const tileYaw = index => [0, -PI / 2, PI, PI / 2][sideOf(index)];
// How pieces share a space, in the space's frame (x along the side, z toward the board's edge), by how many there
// are: one stands a little toward the edge; two one behind the other; then two columns, an odd last one centred.
function shareSpot(count, order, corner) {
  if (count <= 1) return [0, corner ? 0 : .14];
  if (count === 2) return corner ? [(order - .5) * .78, 0] : [0, -.24 + order * .72];
  const rows = Math.ceil(count / 2), row = Math.floor(order / 2), alone = count % 2 && row === rows - 1;
  const gap = corner ? .6 : rows > 2 ? .54 : .66, half = corner ? .38 : .26;
  return [alone ? 0 : ((order % 2) - .5) * 2 * half, (row - (rows - 1) / 2) * gap + (corner ? 0 : .08)];
}
// Visitors on the Just Visiting strip, the L of floor round the cell, by how many there are. The first two stand at
// the ends of its two arms, which leaves its outer corner free for pieces passing through.
const VISITING = [null,
  [[-5.8, 4.78]],
  [[-5.8, 4.78], [-4.78, 5.8]],
  [[-5.8, 4.78], [-4.78, 5.8], [-5.84, 5.84]],
  [[-5.8, 4.78], [-4.78, 5.8], [-5.84, 5.84], [-5.8, 4.16]],
  [[-5.8, 4.78], [-4.78, 5.8], [-5.84, 5.84], [-5.8, 4.16], [-4.16, 5.8]],
  [[-5.8, 4.78], [-4.78, 5.8], [-5.84, 5.84], [-5.8, 4.16], [-4.16, 5.8], [-5.8, 5.31]]];
// Where a moving piece may cross a space, best first: its usual line, then aside along the depth and the side.
// Where a moving piece may cross a space, best first: its usual line, then lanes nearer the inner and outer edge,
// then just past them (a piece going round a full space).
const PASS_SIDE = [[0, .14], [0, -.5], [0, .62], [0, -.82], [0, .9], [0, -1.05]];
const PASS_CORNER = [[0, 0], [.45, .45], [-.45, .45], [.45, -.45], [-.45, -.45], [0, .55], [.55, 0], [0, -.55], [-.55, 0]];
const VISITING_PATH = [[-5.78, 5.78], [-5.84, 5.3], [-5.3, 5.84], [-5.5, 5.5], [-5.84, 4.7], [-4.7, 5.84], [-5.95, 5.95]];
// How far apart two pieces' centres must stay for them not to touch (a piece is about .5 across, the ferry .76 long).
const CLEAR = .64;
// The distance from a point to a straight leg of a route, across the board.
function segmentGap(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
  const t = length ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / length, 0, 1) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}
// Where the game is set. 'blank' is the board alone on a plain floor. 'table' is a table in a room, with every
// player's cash, deeds and name card at their place and a chair behind it; blobs take those chairs once
// `blobs` is switched on. A new scenery is an entry here and a branch in buildScenery.
export const SCENERIES = { blank: { seats: false, blobs: false }, table: { seats: true, blobs: false } };
// The plain floor of the blank scenery, by time of day.
const BLANK = { light: { background: '#c9c3b6', floor: '#d6d0c2', lamp: 2.6, ambient: .62, env: .6 }, dark: { background: '#0b0d14', floor: '#1a1e2b', lamp: 2.4, ambient: .3, env: .32 } };
// The room around the table. A wooden or felt table keeps its lamp-lit room; the 'auto' table follows the
// time of day: pale linen in daylight, midnight cloth under the city's lights.
const ROOMS = {
  light: { background: '#2c2621', lamp: 3.4, ambient: .55, env: .62 },
  dark: { background: '#0f0d0b', lamp: 2.9, ambient: .28, env: .38 },
  day: { background: '#b9b09c', lamp: 2.3, ambient: .6, env: .56 },
  night: { background: '#070a12', lamp: 2.5, ambient: .3, env: .32 },
};
// Camera height (radians above the table) for the two orbiting views.
const ELEVATION = { board: .98, table: .64, attract: .6 };
const TABLES = { stone: 'walnut', bosphorus: 'felt', terracotta: 'oak' };
// Faces a blob can pull. eye: dots, or 'arc' for closed happy eyes; size/open scale the dots; brow: [raise, inner-end tilt]
// (brows only show when set); arms: where the hands go, in the blob's own space, with an optional side-to-side wiggle.
const MOODS = {
  neutral: { mouth: 'line' },
  happy: { eye: 'arc', mouth: 'smile', bounce: .22 },
  laugh: { eye: 'arc', mouth: 'open', mouthSize: [1.4, 1.3], bounce: .32, arms: { right: [-.55, 1.9, 1.5], left: [.55, 1.9, 1.5], wiggle: .08 } },
  surprised: { size: 1.3, open: 1.15, brow: [.12, 0], mouth: 'open', bounce: .12, arms: { right: [-1.05, 3.35, 1], left: [1.05, 3.35, 1] } },
  sad: { size: .9, open: .75, brow: [0, .35], mouth: 'frown', slump: .14 },
  angry: { size: .95, open: .8, brow: [-.04, -.45], mouth: 'frown', mouthSize: [1, .7], shake: true, arms: { right: [-.85, 1.5, 1.7], left: [.85, 1.5, 1.7], wiggle: .1 } },
  think: { brow: [.1, .15], mouth: 'smirk', tilt: .06, arms: { right: [-.3, 3.05, 1.45] } },
  wave: { eye: 'arc', mouth: 'smile', arms: { right: [-1.85, 4.3, .9], wiggle: .3 } },
};
// Where a seated blob sits, and where the seat camera puts your eyes (inside your own blob's head), in station coordinates.
const SEAT_BACK = -3.3, SEAT_EYE = new THREE.Vector3(0, 9.5, -9.4), LOOK = { yaw: 0, pitch: -.52, fov: 58 };
// The character kit: the Blob Character Framework exported from Blender by tools/export_blob_kit.py. Its units are
// metres on a 1.56 tall blob with its feet at 0; at the table it stands on the tabletop, scale times bigger.
const KIT = { url: new URL('./assets/blob-kit.glb?v=20261213-24', import.meta.url).href, scale: 3, eyeY: 3.65 };
const TOKEN_KINDS = ['ferry', 'cat', 'tower', 'tulip', 'tea', 'tram', 'simit', 'gull', 'cezve', 'lantern'];
// How each piece material looks: body, dark and pale tones ('player' is the player's colour), how rough it is,
// whether it is a metal, and otherwise how much clear lacquer it has. The ids are PIECE_MATERIALS in cosmetics.js.
const PIECE_LOOKS = {
  pewter: { tones: ['#cfd0cc', '#55575b', '#e8e6de'], roughness: .4, metal: true },
  silver: { tones: ['#e4e6e8', '#7d8288', '#f8f9fa'], roughness: .18, metal: true },
  gold: { tones: ['#dcb65e', '#8c6a28', '#f5df9e'], roughness: .24, metal: true },
  rosegold: { tones: ['#e0a48c', '#8e5a48', '#f6d2c2'], roughness: .24, metal: true },
  brass: { tones: ['#c9a24a', '#6e5626', '#ead08a'], roughness: .3, metal: true },
  bronze: { tones: ['#b57a4b', '#5e3b22', '#dcaa7c'], roughness: .36, metal: true },
  copper: { tones: ['#c46f45', '#6a3520', '#e8a07a'], roughness: .28, metal: true },
  gunmetal: { tones: ['#5c6066', '#2a2c30', '#9aa0a8'], roughness: .3, metal: true },
  enamel: { tones: ['player', '#2b2723', '#f1ece0'], roughness: .3, coat: 1 },
  porcelain: { tones: ['#f4f1ea', '#2f4a8a', '#fbfaf6'], roughness: .2, coat: 1 },
  ebony: { tones: ['#26201c', '#0e0c0b', '#d9cfbf'], roughness: .25, coat: 1 },
  walnut: { tones: ['#6b4630', '#3a2619', '#c9a77c'], roughness: .45, coat: .4 },
  jade: { tones: ['#4f8f6d', '#2c5a43', '#9cc9b0'], roughness: .3, coat: .7 },
};
const easeInOut = value => value < .5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;

function pointAt(index) {
  index = ((index % 40) + 40) % 40;
  const k = index % 10, a = k === 0 ? EDGE : 5 - k;
  const [x, z] = [[a, EDGE], [-EDGE, a], [-a, -EDGE], [EDGE, -a]][sideOf(index)];
  return new THREE.Vector3(x, TOP, z);
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas graphics are unavailable.');
  return [canvas, context];
}
function toTexture(canvas, srgb = true) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8; // keeps printed text legible at the table's shallow viewing angle
  return texture;
}
function wrapText(context, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (line && context.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  return lines;
}
function fitFont(context, text, weight, size, family, maxWidth) {
  let px = size;
  context.font = `${weight} ${px}px ${family}`;
  while (context.measureText(text).width > maxWidth && px > 8) { px -= 1; context.font = `${weight} ${px}px ${family}`; }
  return px;
}
const luminance = hex => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) / 255; };

// Small printed icons, drawn around the origin at unit size s.
function drawIcon(c, kind, s, color = INK) {
  c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = s * .07; c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  if (kind === 'train') {
    c.roundRect(-.34 * s, -.42 * s, .68 * s, .62 * s, .12 * s); c.stroke();
    c.beginPath(); c.rect(-.24 * s, -.32 * s, .48 * s, .2 * s); c.stroke();
    for (const x of [-.18, .18]) { c.beginPath(); c.arc(x * s, .07 * s, .05 * s, 0, PI * 2); c.fill(); }
    c.beginPath(); c.moveTo(-.22 * s, .22 * s); c.lineTo(-.36 * s, .42 * s); c.moveTo(.22 * s, .22 * s); c.lineTo(.36 * s, .42 * s); c.stroke();
  } else if (kind === 'ferry') {
    c.moveTo(-.46 * s, .02 * s); c.lineTo(.46 * s, .02 * s); c.lineTo(.32 * s, .24 * s); c.lineTo(-.32 * s, .24 * s); c.closePath(); c.stroke();
    c.beginPath(); c.rect(-.26 * s, -.16 * s, .5 * s, .18 * s); c.stroke();
    c.beginPath(); c.rect(.02 * s, -.4 * s, .12 * s, .24 * s); c.fill();
    c.beginPath(); for (let x = -.46; x <= .46; x += .02) c.lineTo(x * s, (.38 + Math.sin(x * 22) * .03) * s); c.stroke();
  } else if (kind === 'bulb') {
    c.arc(0, -.12 * s, .26 * s, PI * .8, PI * 2.2); c.lineTo(.1 * s, .24 * s); c.lineTo(-.1 * s, .24 * s); c.closePath(); c.stroke();
    c.beginPath(); c.moveTo(-.1 * s, .32 * s); c.lineTo(.1 * s, .32 * s); c.moveTo(-.07 * s, .4 * s); c.lineTo(.07 * s, .4 * s); c.stroke();
    c.beginPath(); c.moveTo(-.06 * s, .2 * s); c.lineTo(-.06 * s, -.05 * s); c.lineTo(0, -.15 * s); c.lineTo(.06 * s, -.05 * s); c.lineTo(.06 * s, .2 * s); c.stroke();
  } else if (kind === 'drop') {
    c.moveTo(0, -.42 * s); c.bezierCurveTo(.12 * s, -.18 * s, .3 * s, 0, .3 * s, .14 * s); c.arc(0, .14 * s, .3 * s, 0, PI); c.bezierCurveTo(-.3 * s, 0, -.12 * s, -.18 * s, 0, -.42 * s); c.stroke();
    c.beginPath(); c.arc(0, .14 * s, .17 * s, PI * .55, PI * .95); c.stroke();
  } else if (kind === 'diamond') {
    c.moveTo(0, -.38 * s); c.lineTo(.3 * s, 0); c.lineTo(0, .38 * s); c.lineTo(-.3 * s, 0); c.closePath(); c.stroke();
    c.font = `700 ${.36 * s}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('₺', 0, .02 * s);
  } else if (kind === 'chest') {
    c.roundRect(-.4 * s, -.2 * s, .8 * s, .5 * s, .05 * s); c.stroke();
    c.beginPath(); c.moveTo(-.4 * s, -.2 * s); c.quadraticCurveTo(0, -.52 * s, .4 * s, -.2 * s); c.stroke();
    c.beginPath(); c.moveTo(-.4 * s, -.02 * s); c.lineTo(.4 * s, -.02 * s); c.stroke();
    c.beginPath(); c.rect(-.07 * s, -.08 * s, .14 * s, .16 * s); c.fill();
  } else if (kind === 'tea') {
    c.moveTo(-.2 * s, -.34 * s); c.lineTo(.2 * s, -.34 * s); c.quadraticCurveTo(.06 * s, -.05 * s, .17 * s, .22 * s); c.lineTo(-.17 * s, .22 * s); c.quadraticCurveTo(-.06 * s, -.05 * s, -.2 * s, -.34 * s); c.stroke();
    c.beginPath(); c.ellipse(0, .32 * s, .36 * s, .08 * s, 0, 0, PI * 2); c.stroke();
    c.globalAlpha = .55; c.beginPath(); c.moveTo(-.16 * s, -.12 * s); c.quadraticCurveTo(-.03 * s, .02 * s, -.12 * s, .18 * s); c.lineTo(.12 * s, .18 * s); c.quadraticCurveTo(.03 * s, .02 * s, .16 * s, -.12 * s); c.closePath(); c.fillStyle = '#9b3b22'; c.fill();
  } else if (kind === 'arrow') {
    c.moveTo(.4 * s, 0); c.lineTo(-.34 * s, 0); c.stroke();
    c.beginPath(); c.moveTo(-.4 * s, 0); c.lineTo(-.18 * s, -.18 * s); c.lineTo(-.18 * s, .18 * s); c.closePath(); c.fill();
  } else if (kind === 'barrier') {
    c.rect(-.42 * s, -.12 * s, .84 * s, .2 * s); c.stroke();
    c.save(); c.clip(); for (let x = -.6; x < .6; x += .16) { c.beginPath(); c.moveTo(x * s, .1 * s); c.lineTo((x + .1) * s, -.14 * s); c.lineTo((x + .18) * s, -.14 * s); c.lineTo((x + .08) * s, .1 * s); c.fillStyle = RED; c.fill(); } c.restore();
    c.beginPath(); c.moveTo(-.32 * s, .08 * s); c.lineTo(-.32 * s, .4 * s); c.moveTo(.32 * s, .08 * s); c.lineTo(.32 * s, .4 * s); c.stroke();
  }
  c.restore();
}

// The printed board top, drawn once. Each space is drawn in its own frame so text reads from outside.
function paintBoard(size) {
  const [canvas, c] = makeCanvas(size, size), k = size / W, px = value => (value + HALF) * k;
  c.fillStyle = PAPER; c.fillRect(0, 0, size, size);
  // A faint paper grain under the print.
  for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(90,70,40,${Math.random() * .035})`; c.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1); }
  const inner = CORNER * k;
  c.fillStyle = '#e7dfc8'; c.fillRect(inner, inner, size - 2 * inner, size - 2 * inner);
  c.strokeStyle = INK; c.lineWidth = k * .018;
  c.strokeRect(k * .02, k * .02, size - k * .04, size - k * .04);
  c.strokeRect(inner, inner, size - 2 * inner, size - 2 * inner);
  c.lineWidth = k * .006; c.strokeRect(inner + k * .08, inner + k * .08, size - 2 * inner - k * .16, size - 2 * inner - k * .16);
  for (const square of BOARD) {
    if (square.index % 10 === 0) continue;
    const at = pointAt(square.index), w = k, d = CORNER * k;
    c.save(); c.translate(px(at.x), px(at.z)); c.rotate([0, PI / 2, PI, -PI / 2][sideOf(square.index)]);
    c.lineWidth = k * .012; c.strokeStyle = INK; c.strokeRect(-w / 2, -d / 2, w, d);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = INK;
    const nameLines = (y, size) => {
      c.font = `600 ${size}px ${SANS}`;
      const lines = wrapText(c, square.name.toLocaleUpperCase('en'), w * .86);
      lines.forEach((line, i) => { fitFont(c, line, 600, size, SANS, w * .88); c.fillText(line, 0, y + (i - (lines.length - 1) / 2) * size * 1.08); });
    };
    const price = text => { c.font = `500 ${k * .118}px ${MONO}`; c.fillText(text, 0, d / 2 - k * .15); };
    if (square.type === 'property') {
      c.fillStyle = square.color; c.fillRect(-w / 2, -d / 2, w, d * .22);
      c.strokeRect(-w / 2, -d / 2, w, d * .22); c.fillStyle = INK;
      nameLines(-d / 2 + d * .37, k * .118); price('₺' + square.price);
    } else if (square.type === 'railroad' || square.type === 'utility') {
      nameLines(-d / 2 + k * .24, k * .108);
      drawIcon(c, square.type === 'utility' ? (square.index === 12 ? 'bulb' : 'drop') : square.index === 35 ? 'ferry' : 'train', k * .62, INK);
      price('₺' + square.price);
    } else if (square.type === 'chance') {
      nameLines(-d / 2 + k * .2, k * .1);
      c.font = `700 ${k * .78}px Georgia, serif`; c.fillStyle = DECKS.chance.color; c.fillText('?', 0, k * .12);
    } else if (square.type === 'community') {
      nameLines(-d / 2 + k * .2, k * .1);
      drawIcon(c, 'chest', k * .7, DECKS.community.color);
      c.font = `500 ${k * .085}px ${MONO}`; c.fillStyle = INK; c.fillText('FOLLOW THE CARD', 0, d / 2 - k * .18);
    } else if (square.type === 'tax') {
      nameLines(-d / 2 + k * .22, k * .11);
      drawIcon(c, 'diamond', k * .6, INK); price('PAY ₺' + square.amount);
    }
    c.restore();
  }
  // Corners, each drawn in board coordinates with diagonal text facing its outer corner.
  const corner = (index, angle, draw) => { const at = pointAt(index); c.save(); c.translate(px(at.x), px(at.z)); c.lineWidth = k * .012; c.strokeStyle = INK; c.strokeRect(-CORNER * k / 2, -CORNER * k / 2, CORNER * k, CORNER * k); c.rotate(angle); c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; draw(); c.restore(); };
  corner(0, -PI / 4, () => {
    c.font = `700 ${k * .34}px ${SANS}`; c.fillStyle = RED; c.fillText('START', 0, -k * .04);
    c.font = `500 ${k * .085}px ${MONO}`; c.fillStyle = INK; c.fillText('COLLECT YOUR SALARY', 0, -k * .34); c.fillText('AS YOU PASS', 0, -k * .24);
    c.save(); c.translate(0, k * .32); drawIcon(c, 'arrow', k * .9, RED); c.restore();
  });
  {
    // Detour: a fenced lot on the inner square, visitors on the outer strip.
    const x0 = px(-HALF + .6), z0 = px(HALF - CORNER), s = k;
    c.save(); c.strokeStyle = INK; c.lineWidth = k * .012;
    const at = pointAt(10); c.strokeRect(px(at.x) - CORNER * k / 2, px(at.z) - CORNER * k / 2, CORNER * k, CORNER * k);
    c.fillStyle = '#d9cfb3'; c.fillRect(x0, z0, s, s); c.strokeRect(x0, z0, s, s);
    c.strokeStyle = '#3a342c'; c.lineWidth = k * .028;
    for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(x0 + i * s / 6, z0 + s * .08); c.lineTo(x0 + i * s / 6, z0 + s * .92); c.stroke(); }
    c.translate(x0 + s / 2, z0 + s / 2); c.rotate(PI / 4); c.fillStyle = PAPER; c.fillRect(-s * .52, -s * .13, s * 1.04, s * .26);
    c.fillStyle = RED; c.font = `700 ${k * .17}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('DETOUR', 0, k * .01);
    c.restore();
    c.save(); c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${k * .14}px ${SANS}`;
    c.translate(px(-HALF + .3), px(HALF - CORNER / 2 - .3)); c.rotate(PI / 2); c.fillText('JUST', 0, 0); c.restore();
    c.save(); c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${k * .14}px ${SANS}`;
    c.translate(px(-HALF + CORNER / 2 + .3), px(HALF - .3)); c.fillText('VISITING', 0, 0); c.restore();
  }
  corner(20, 3 * PI / 4, () => {
    c.font = `700 ${k * .2}px ${SANS}`; c.fillText('TEA BREAK', 0, k * .38);
    drawIcon(c, 'tea', k * .7, INK);
    c.font = `500 ${k * .075}px ${MONO}`; c.fillText('A QUIET CORNER', 0, -k * .45);
  });
  corner(30, -3 * PI / 4, () => {
    c.font = `700 ${k * .17}px ${SANS}`; c.fillStyle = RED; c.fillText('TAKE A', 0, -k * .4); c.fillText('DETOUR', 0, -k * .2);
    c.save(); c.translate(0, k * .15); drawIcon(c, 'barrier', k * .7, INK); c.restore();
    c.font = `500 ${k * .07}px ${MONO}`; c.fillStyle = INK; c.fillText('NO SALARY ON THE WAY', 0, k * .52);
  });
  // Centre: the map of the city, with the two card spaces on top of it.
  paintMap(c, k, HALF, { sans: SANS, mono: MONO, ink: INK, red: RED });
  c.save(); c.translate(size / 2, size / 2); c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [deck, spec] of Object.entries(DECKS)) {
    c.save(); c.translate(spec.x * k, spec.z * k); c.rotate(PI / 4);
    // The deck's place: a square-cornered outline, dashed in the deck's colour.
    c.fillStyle = 'rgba(240,233,214,.86)'; c.fillRect(-CARD.w * k * .56, -CARD.h * k * .58, CARD.w * k * 1.12, CARD.h * k * 1.16);
    c.setLineDash([k * .06, k * .045]); c.lineWidth = k * .014; c.strokeStyle = spec.color;
    c.strokeRect(-CARD.w * k * .56, -CARD.h * k * .58, CARD.w * k * 1.12, CARD.h * k * 1.16); c.setLineDash([]);
    c.fillStyle = spec.color; c.font = `700 ${k * .16}px ${SANS}`; c.fillText(spec.en, 0, deck === 'chance' ? CARD.h * k * .74 : -CARD.h * k * .74);
    c.restore();
  }
  c.restore();
  return canvas;
}

// The framed map on the wall: the board's own map printed whole on a sheet of its own, neatline, title and compass
// and all, with a margin of paper round it and none of the card spaces the board prints over it.
function wallMapCanvas(size) {
  const margin = .14, half = MAP_HALF + margin, k = size / (2 * half), [canvas, c] = makeCanvas(size, size);
  c.fillStyle = PAPER; c.fillRect(0, 0, size, size);
  for (let i = 0; i < 4000; i++) { c.fillStyle = `rgba(90,70,40,${Math.random() * .03})`; c.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1); }
  paintMap(c, k, half, { sans: SANS, mono: MONO, ink: INK, red: RED, copy: true });
  return canvas;
}

function noiseCanvas(size, alpha, tint = [128, 128, 128]) {
  const [canvas, c] = makeCanvas(size, size), image = c.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = Math.random() * 255;
    image.data[i] = tint[0] + (n - 128) * alpha; image.data[i + 1] = tint[1] + (n - 128) * alpha; image.data[i + 2] = tint[2] + (n - 128) * alpha; image.data[i + 3] = 255;
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

function woodCanvas(kind) {
  const size = 1024, [canvas, c] = makeCanvas(size, size);
  if (kind === 'felt' || kind === 'linen' || kind === 'midnight') {
    c.drawImage(noiseCanvas(size, .18, kind === 'felt' ? [38, 88, 78] : kind === 'linen' ? [186, 177, 157] : [20, 29, 46]), 0, 0);
    if (kind !== 'felt') {
      // Woven cloth: fine crossing threads.
      c.globalAlpha = .06; c.strokeStyle = kind === 'linen' ? '#6b5d45' : '#9db4d6'; c.lineWidth = 1;
      c.beginPath(); for (let i = 0; i < size; i += 4) { c.moveTo(i + .5, 0); c.lineTo(i + .5, size); c.moveTo(0, i + .5); c.lineTo(size, i + .5); } c.stroke();
    }
    return canvas;
  }
  const [r, g, b] = kind === 'oak' ? [176, 132, 88] : [92, 58, 36];
  c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(0, 0, size, size);
  // Grain: long, wavering streaks of darker and lighter wood, plus a few knots.
  for (let i = 0; i < 520; i++) {
    const y = Math.random() * size, shade = (Math.random() - .5) * 46, wave = Math.random() * 30, phase = Math.random() * 6;
    c.strokeStyle = `rgba(${r + shade},${g + shade * .8},${b + shade * .6},${.18 + Math.random() * .3})`;
    c.lineWidth = .6 + Math.random() * 2.6;
    c.beginPath();
    for (let x = -10; x <= size + 10; x += 16) c.lineTo(x, y + Math.sin(x / 140 + phase) * wave + Math.sin(x / 37 + phase) * 2);
    c.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    for (let ring = 1; ring < 9; ring++) { c.strokeStyle = `rgba(${r * .5},${g * .45},${b * .4},.18)`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y, ring * 7, ring * 2.4, 0, 0, PI * 2); c.stroke(); }
  }
  // Planks.
  c.fillStyle = 'rgba(20,10,4,.45)';
  for (let y = 0; y < size; y += size / 4) c.fillRect(0, y, size, 3);
  return canvas;
}

function noteCanvas(value) {
  const [canvas, c] = makeCanvas(512, 256);
  c.fillStyle = NOTE_COLORS[value]; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = 'rgba(50,38,25,.5)'; c.lineWidth = 3; c.strokeRect(12, 12, 488, 232);
  c.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) { c.strokeStyle = `rgba(50,38,25,${.12 + i * .03})`; c.beginPath(); for (let x = 22; x <= 490; x += 3) c.lineTo(x, 128 + Math.sin(x / 16 + i * 1.3) * (60 - i * 9)); c.stroke(); }
  c.fillStyle = NOTE_COLORS[value]; c.beginPath(); c.ellipse(256, 128, 112, 74, 0, 0, PI * 2); c.fill();
  c.strokeStyle = 'rgba(50,38,25,.55)'; c.lineWidth = 2; c.stroke();
  c.fillStyle = '#2b241c'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `700 ${value >= 100 ? 70 : 80}px ${SANS}`; c.fillText('₺' + value, 256, 132);
  c.font = `600 28px ${SANS}`; for (const [x, y] of [[50, 44], [462, 44], [50, 214], [462, 214]]) c.fillText(String(value), x, y);
  c.font = `500 15px ${MONO}`; c.fillText('ISTANBUL EXCHANGE', 256, 34); c.fillText('BANK OF THE CITY', 256, 224);
  return canvas;
}

function deedCanvas(square, mortgaged) {
  const [canvas, c] = makeCanvas(360, 520);
  c.fillStyle = '#f5f1e4'; c.fillRect(0, 0, 360, 520);
  // The same double frame as the decks' cards: a heavy line near the edge and a fine one inside it.
  c.strokeStyle = INK; c.lineWidth = 4; c.strokeRect(9, 9, 342, 502);
  c.lineWidth = 1.5; c.strokeRect(16, 16, 328, 488); c.lineWidth = 3;
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (mortgaged) {
    c.font = `600 26px ${SANS}`; wrapText(c, square.name.toLocaleUpperCase('en'), 300).forEach((line, i) => c.fillText(line, 180, 120 + i * 32));
    c.save(); c.translate(180, 280); c.rotate(-.2); c.strokeStyle = RED; c.lineWidth = 6; c.strokeRect(-140, -44, 280, 88);
    c.fillStyle = RED; c.font = `700 40px ${SANS}`; c.fillText('MORTGAGED', 0, 2); c.restore();
    c.font = `500 22px ${MONO}`; c.fillText(`FOR ₺${Math.floor(square.price / 2)}`, 180, 380);
    c.font = `400 17px ${MONO}`; c.fillText(`LIFT FOR ₺${Math.ceil(Math.floor(square.price / 2) * 1.1)}`, 180, 420);
    return canvas;
  }
  const header = square.color || '#d8d2c0';
  c.fillStyle = header; c.fillRect(24, 24, 312, 112); c.strokeRect(24, 24, 312, 112);
  c.fillStyle = square.color && luminance(header) < .5 ? '#fff' : INK;
  c.font = `500 15px ${MONO}`; c.fillText(square.type === 'property' ? 'TITLE DEED' : square.type === 'railroad' ? 'STATION' : 'CITY UTILITY', 180, 46);
  c.font = `700 30px ${SANS}`;
  const lines = wrapText(c, square.name.toLocaleUpperCase('en'), 290);
  lines.forEach((line, i) => { fitFont(c, line, 700, 30, SANS, 296); c.fillText(line, 180, 92 + (i - (lines.length - 1) / 2) * 32); });
  c.fillStyle = INK;
  // A label on the left and its value on the right; a long value gets smaller type rather than running into the label.
  const row = (label, value, y, bold) => {
    c.font = `${bold ? 600 : 400} 21px ${SANS}`; c.textAlign = 'left'; c.fillText(label, 40, y);
    const room = 280 - c.measureText(label).width - 14;
    let size = 21; c.font = `${bold ? 600 : 500} ${size}px ${MONO}`;
    while (size > 13 && c.measureText(value).width > room) { size -= 1; c.font = `${bold ? 600 : 500} ${size}px ${MONO}`; }
    c.textAlign = 'right'; c.fillText(value, 320, y); c.textAlign = 'center';
  };
  if (square.type === 'property') {
    row('Rent', '₺' + square.rents[0], 172, true);
    row('Full colour set', '₺' + square.rents[0] * 2, 204);
    for (let i = 1; i <= 4; i++) row(`With ${i} house${i > 1 ? 's' : ''}`, '₺' + square.rents[i], 204 + i * 32);
    row('With a hotel', '₺' + square.rents[5], 364, true);
    c.fillRect(40, 392, 280, 2);
    row('Houses cost', '₺' + square.buildCost, 420); row('Hotels cost', `₺${square.buildCost} + 4 houses`, 452); row('Mortgage', '₺' + square.price / 2, 484);
  } else if (square.type === 'railroad') {
    square.rents.forEach((rent, i) => row(i ? `${i + 1} stations owned` : 'Rent', '₺' + rent, 180 + i * 40, !i));
    c.save(); c.translate(180, 380); drawIcon(c, square.index === 35 ? 'ferry' : 'train', 120); c.restore();
    row('Mortgage', '₺' + square.price / 2, 484);
  } else {
    c.font = `400 20px ${SANS}`;
    ['One utility owned:', 'rent is 4 × the dice.', '', 'Both utilities owned:', 'rent is 10 × the dice.'].forEach((line, i) => c.fillText(line, 180, 180 + i * 32));
    c.save(); c.translate(180, 380); drawIcon(c, square.index === 12 ? 'bulb' : 'drop', 120); c.restore();
    row('Mortgage', '₺' + square.price / 2, 484);
  }
  return canvas;
}

function cardBackCanvas(deck) {
  const [canvas, c] = makeCanvas(760, 480), spec = DECKS[deck];
  c.fillStyle = spec.color; c.fillRect(0, 0, 760, 480);
  c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 6; c.strokeRect(22, 22, 716, 436);
  c.lineWidth = 2; c.strokeRect(36, 36, 688, 408);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (deck === 'chance') { c.font = `700 210px Georgia, serif`; c.fillText('?', 380, 230); }
  else { c.save(); c.translate(380, 220); drawIcon(c, 'chest', 230, '#fff'); c.restore(); }
  c.font = `700 40px ${SANS}`; c.fillText(spec.en, 380, 400);
  return canvas;
}

// The card in a player's name plate, printed like the game's cards: ivory, a heavy rule near the edge and a fine
// one inside it, a small diamond in the player's colour either side of the name, and their cash below.
function plateCanvas(player, cash) {
  const [canvas, c] = makeCanvas(800, 200), color = player.color || '#a75542';
  c.fillStyle = '#f3ecda'; c.fillRect(0, 0, 800, 200);
  for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(90,70,40,${Math.random() * .04})`; c.fillRect(Math.random() * 800, Math.random() * 200, 1 + Math.random() * 3, 1); }
  c.strokeStyle = INK; c.lineWidth = 6; c.strokeRect(9, 9, 782, 182); c.lineWidth = 2; c.strokeRect(20, 20, 760, 160);
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  const y = cash == null ? 102 : 80;
  fitFont(c, player.name, 700, 64, SANS, 600); c.fillText(player.name, 400, y);
  const half = Math.min(300, c.measureText(player.name).width / 2);
  c.fillStyle = color;
  for (const side of [-1, 1]) { const x = 400 + side * (half + 34); c.beginPath(); c.moveTo(x, y - 13); c.lineTo(x + 13, y); c.lineTo(x, y + 13); c.lineTo(x - 13, y); c.closePath(); c.fill(); }
  if (cash == null) return canvas;
  // The cash on the plate always equals the notes stacked in front of it.
  c.font = `600 42px ${MONO}`; c.fillStyle = player.bankrupt ? RED : '#3d372e';
  c.fillText(player.bankrupt ? 'BANKRUPT' : '₺' + Math.round(cash).toLocaleString('en-US'), 400, 140);
  return canvas;
}

// A speech bubble for chat lines and emotes, drawn above a character's head: a printed slip like the cards, square
// cornered, with a heavy line round its edge (and its pointer) and a fine one inside.
function bubbleCanvas(text) {
  const [canvas, c] = makeCanvas(512, 256);
  c.fillStyle = '#f5f1e4'; c.strokeStyle = INK; c.lineWidth = 4; c.lineJoin = 'miter';
  c.beginPath(); c.moveTo(12, 12); c.lineTo(500, 12); c.lineTo(500, 202); c.lineTo(280, 202); c.lineTo(256, 244); c.lineTo(232, 202); c.lineTo(12, 202); c.closePath(); c.fill(); c.stroke();
  c.lineWidth = 1.5; c.strokeStyle = 'rgba(36,33,28,.6)'; c.strokeRect(22, 22, 468, 170);
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  const short = [...text].length <= 3;
  c.font = short ? `400 112px ${SANS}` : `500 36px ${SANS}`;
  let lines = short ? [text] : wrapText(c, text, 440);
  if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = lines[2].replace(/\s*\S*$/, '') + '…'; }
  lines.forEach((line, i) => c.fillText(line, 256, 107 + (i - (lines.length - 1) / 2) * 44));
  return canvas;
}

// An owner's mark as a rubber stamp leaves it on the board: a double ruled box with OWNED BY over the owner's name,
// and for a mortgaged space a second, smaller stamp reading MORTGAGED. Each is drawn straight, as a mask (white ink
// on black) that the game colours in its material: a coloured stamp on a clear canvas would turn grey from across
// the table, because its smaller copies average the ink with the clear (black) pixels round it. The tilt and the
// place on the space are the game's, so one drawing serves every space. wear picks the pattern of flecks.
const STAMP_PX = 700; // canvas pixels to a board unit
function stampWear(c, w, h, wear) {
  let seed = 977 + wear * 7919;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // A firm, even impression: a touch lighter towards one side, a little mottled, flecked where the rubber missed,
  // a couple of hairline scratches. Painted in black, which takes ink away from the mask.
  const side = rand() * PI * 2, fade = c.createLinearGradient(w / 2 - Math.cos(side) * w / 2, h / 2 - Math.sin(side) * h / 2, w / 2 + Math.cos(side) * w / 2, h / 2 + Math.sin(side) * h / 2);
  fade.addColorStop(0, 'rgba(0,0,0,.14)'); fade.addColorStop(.45, 'rgba(0,0,0,.03)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = fade; c.fillRect(0, 0, w, h);
  const area = w * h / (560 * 300);
  for (let i = 0; i < 110 * area; i++) { c.fillStyle = `rgba(0,0,0,${.03 + rand() * .06})`; c.beginPath(); c.arc(rand() * w, rand() * h, 6 + rand() * 14, 0, PI * 2); c.fill(); }
  for (let i = 0; i < 650 * area; i++) { c.fillStyle = `rgba(0,0,0,${.5 + rand() * .5})`; c.beginPath(); c.arc(rand() * w, rand() * h, .5 + rand() ** 3 * 2.2, 0, PI * 2); c.fill(); }
  c.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const x = rand() * w, y = rand() * h, a = rand() * PI, l = 16 + rand() * 50;
    c.strokeStyle = `rgba(0,0,0,${.45 + rand() * .35})`; c.lineWidth = .8 + rand() * 1.2;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
}
function stampBox(c, w, h, outer, inner) {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
  c.strokeStyle = c.fillStyle = '#fff'; c.lineJoin = 'miter';
  const m = 8;
  c.lineWidth = outer; c.strokeRect(m + outer / 2, m + outer / 2, w - 2 * m - outer, h - 2 * m - outer);
  const gap = m + outer + inner * 2.4;
  c.lineWidth = inner; c.strokeRect(gap, gap, w - 2 * gap, h - 2 * gap);
  c.textAlign = 'center'; c.textBaseline = 'middle';
}
// One line of the name at up to max px across width: set narrower (to 72%) before it is set smaller, so a long
// name stays as tall as it can.
function stampLine(c, text, max, width) {
  c.letterSpacing = '1px'; c.font = `700 ${max}px ${DISPLAY}`;
  const wide = c.measureText(text).width, squeeze = Math.min(1, Math.max(.72, width / wide));
  let size = max;
  while (size > 24 && (c.font = `700 ${size}px ${DISPLAY}`, c.measureText(text).width * squeeze > width)) size -= 2;
  return { text, size, squeeze };
}
function ownerStampMask(name, lang, wear) {
  const w = 560, h = 300, [canvas, c] = makeCanvas(w, h), tr = lang === 'tr';
  stampBox(c, w, h, 13, 3.5);
  c.letterSpacing = '8px'; c.font = `500 44px ${MONO}`; c.fillText(tr ? 'SAHİBİ' : 'OWNED BY', w / 2, 74);
  // The name in capitals: on one line, or on two where it can break (at a space, or after a hyphen, underscore
  // or full stop), whichever reads larger; narrowed type counts as somewhat smaller.
  let chars = [...name.trim()];
  if (chars.length > 18) chars = [...chars.slice(0, 17).join('').trim(), '…'];
  const label = chars.join('').toLocaleUpperCase(tr ? 'tr' : 'en'), width = 450;
  const reads = set => Math.min(...set.map(line => line.size * line.squeeze ** .7));
  let lines = [stampLine(c, label, 112, width)];
  for (const m of label.matchAll(/ |[-_.](?=.)/g)) {
    const first = label.slice(0, m[0] === ' ' ? m.index : m.index + 1).trim(), second = label.slice(m.index + 1).trim();
    if (!first || !second) continue;
    let two = [first, second].map(text => stampLine(c, text, 84, width));
    const size = Math.min(two[0].size, two[1].size); two = two.map(line => ({ ...line, size }));
    // Between breaks that read alike, the more even pair.
    const even = set => set.length < 2 ? 0 : -Math.abs(set[0].text.length - set[1].text.length) * .5;
    if (reads(two) + even(two) > reads(lines) + even(lines)) lines = two;
  }
  const step = lines.length > 1 ? lines[0].size * .9 : 0, middle = 178;
  lines.forEach((line, i) => {
    c.save(); c.translate(w / 2, middle + (i - (lines.length - 1) / 2) * step + line.size * .04); c.scale(line.squeeze, 1);
    c.letterSpacing = '1px'; c.font = `700 ${line.size}px ${DISPLAY}`; c.fillText(line.text, 0, 0); c.restore();
  });
  c.letterSpacing = '0px';
  stampWear(c, w, h, wear);
  return canvas;
}
function mortgageStampMask(lang, wear) {
  const w = 420, h = 112, [canvas, c] = makeCanvas(w, h), word = lang === 'tr' ? 'İPOTEKLİ' : 'MORTGAGED';
  stampBox(c, w, h, 8, 2.5);
  const line = stampLine(c, word, 64, 330);
  c.save(); c.translate(w / 2, h / 2 + 3); c.scale(line.squeeze, 1); c.letterSpacing = '6px'; c.font = `700 ${line.size}px ${DISPLAY}`; c.fillText(word, 0, 0); c.restore();
  c.letterSpacing = '0px';
  stampWear(c, w, h, wear + 11);
  return canvas;
}

function glowCanvas(round) {
  const [canvas, c] = makeCanvas(256, 256);
  if (round) {
    const g = c.createRadialGradient(128, 128, 10, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  } else {
    // A soft frame used to highlight a board space.
    for (let i = 0; i < 18; i++) { c.strokeStyle = `rgba(255,255,255,${(1 - i / 18) ** 2})`; c.lineWidth = 2; c.strokeRect(6 + i, 6 + i, 244 - 2 * i, 244 - 2 * i); }
  }
  return canvas;
}

function diceFace(value) {
  const pips = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  const [canvas, c] = makeCanvas(256, 256);
  c.fillStyle = '#f7f3ea'; c.fillRect(0, 0, 256, 256);
  for (const [x, y] of pips[value]) {
    const cx = 128 + x * 60, cy = 128 + y * 60, r = value === 1 ? 30 : 22;
    // Drilled, painted pips: a soft shadowed rim, then a clean dark centre.
    c.fillStyle = 'rgba(110,98,82,.3)'; c.beginPath(); c.arc(cx, cy + 1.5, r + 3, 0, PI * 2); c.fill();
    const g = c.createRadialGradient(cx + r * .25, cy + r * .3, r * .1, cx, cy, r);
    g.addColorStop(0, value === 1 ? '#a1301f' : '#34302b'); g.addColorStop(1, value === 1 ? '#5e150d' : '#0d0c0b');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, PI * 2); c.fill();
  }
  return canvas;
}

// A box with smooth-shaded rounded edges, so small models catch a highlight on every edge.
function roundedBox(width, height, depth, radius, segments = 4) {
  const geometry = new THREE.BoxGeometry(width, height, depth, segments, segments, segments);
  const size = [width, height, depth], position = geometry.attributes.position, normal = geometry.attributes.normal;
  const vertex = new THREE.Vector3(), core = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i);
    size.forEach((length, axis) => {
      const value = vertex.getComponent(axis), half = length / 2;
      const edge = half - length / segments;
      const inner = Math.abs(value) > half - 1e-6 ? Math.sign(value) * (half - radius) : edge > 1e-9 ? value * (half - radius) / edge : 0;
      core.setComponent(axis, inner);
    });
    vertex.sub(core);
    if (vertex.lengthSq() < 1e-10) vertex.fromBufferAttribute(normal, i); else vertex.normalize();
    normal.setXYZ(i, vertex.x, vertex.y, vertex.z);
    vertex.multiplyScalar(radius).add(core); position.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  return geometry;
}
// Height of a cube's centre above the surface it rests on, for any orientation.
const labelAt = new THREE.Vector3(), matrix = new THREE.Matrix4(), headAt = new THREE.Vector3(), shoulderAt = new THREE.Vector3(), reachTo = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function support(quaternion) {
  const e = matrix.makeRotationFromQuaternion(quaternion).elements;
  return DIE / 2 * (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9]));
}
const HULL = new THREE.Shape();
HULL.moveTo(0, .31); HULL.quadraticCurveTo(.16, .12, .13, -.12); HULL.quadraticCurveTo(.12, -.28, 0, -.29);
HULL.quadraticCurveTo(-.12, -.28, -.13, -.12); HULL.quadraticCurveTo(-.16, .12, 0, .31);
// Classic gabled game pieces: a house and a longer hotel.
function gable(width, wall, peak, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0); shape.lineTo(width / 2, 0); shape.lineTo(width / 2, wall); shape.lineTo(0, peak); shape.lineTo(-width / 2, wall); shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .008, bevelSize: .008, bevelSegments: 2 });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** A demand-rendered table. The surrounding HTML remains the accessible UI. */
export class BoardScene {
  constructor(container, { onSelect = () => {}, onReady, onError, onLook, onCard, onDice } = {}) {
    this.container = container;
    this.callbacks = { onSelect, onReady, onError, onLook, onCard, onDice };
    this.options = { selected: null, theme: 'light', palette: 'auto', scenery: 'table', reducedMotion: false, animate: true, lang: 'en', viewer: null, speed: 1, lively: true, attract: false, inset: { x: 0, y: 0 }, city: null, relief: true, view: 'full' };
    this.materials = new Map(); this.geometries = new Map(); this.textures = new Map();
    this.tokens = new Map(); this.stations = new Map(); this.tiles = []; this.highlights = new Map();
    this.animations = []; this.ambient = []; this.listeners = []; this.characters = new Map(); this.sipsLeft = new Map();
    // 'board' fills the screen with the board and 'table' steps back to show everyone seated; both orbit.
    // 'seat' puts the camera at your own chair (local games: the player whose turn it is).
    this.mode = 'board'; this.labels = new Map(); this.inset = { x: 0, y: 0 }; this.insetKey = ''; this.hovered = null; this.attract = false;
    this.clock = 0; this.last = 0; this.boatHold = 0; this.ratio = 1; this.slow = 0; this.fast = false; this.idle = 0; this.night = false; this.look = { ...LOOK }; this.targetLook = { ...LOOK }; this.eye = new THREE.Vector3(); this.eyeReady = false; this.locked = false;
    this.state = null; this.view = null; this.actionId = null;
    this.destroyed = false; this.failed = false; this.ready = false; this.frame = 0;
    this.focus = new THREE.Vector3(0, 0, .3); this.focusTarget = this.focus.clone(); this.focusZoom = 1; this.focusZoomTarget = 1;
    this.cameraState = { azimuth: 0, elevation: ELEVATION.board, zoom: 1 }; this.targetCamera = { ...this.cameraState };
    this.pointer = null; this.raycaster = new THREE.Raycaster(); this.pointerVector = new THREE.Vector2();
    this.whenReady = this.init().catch(error => this.fail(error));
  }

  async init() {
    // The board is printed once, so its fonts and the city map must be here first.
    await Promise.all([...[`700 40px ${SANS}`, `600 40px ${SANS}`, `500 40px ${MONO}`, `700 40px ${DISPLAY}`, ...MAP_FONTS].map(font => document.fonts?.load(font).catch(() => {})), mapReady]);
    this.renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    await this.renderer.init();
    if (this.destroyed) { this.renderer.dispose(); return; }
    this.backend = this.renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.onDeviceLost = () => this.fail(new Error('The 3D graphics device was lost. Reload the page to set the table again.'));
    const canvas = this.renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;cursor:grab';
    canvas.setAttribute('aria-hidden', 'true'); canvas.dataset.boardCanvas = '3d';
    this.container.appendChild(canvas);
    this.labelLayer = document.createElement('div'); this.labelLayer.className = 'token-labels'; this.labelLayer.setAttribute('aria-hidden', 'true'); this.container.appendChild(this.labelLayer);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, .1, 420);
    this.buildLights();
    this.buildEnvironment();
    this.buildPipeline();
    this.board = new THREE.Group(); this.scene.add(this.board);
    this.pieces = new THREE.Group(); this.scene.add(this.pieces);
    this.effects = new THREE.Group(); this.scene.add(this.effects);
    // The settings that decide what is built (the raised map, the view from the windows, the time of day, the
    // tabletop and the scenery) are taken before it is, so the room is built once, as it is to be seen.
    for (const key of ['relief', 'view', 'theme', 'palette', 'scenery']) if (this.pending?.[1]?.[key] !== undefined) this.options[key] = this.pending[1][key];
    setRelief(this.options.relief !== false);
    this.buildBoard();
    this.buildDecks();
    this.buildBank();
    this.buildScenery();
    this.city = buildCity(this); this.city.setNight(this.night);
    this.makeDice();
    this.bindControls();
    this.blinker = setInterval(() => this.blink(), 1400);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.container);
    this.ready = true;
    this.resize();
    this.callbacks.onReady?.(this.backend);
    const pending = this.pending; this.pending = null;
    this.update(pending?.[0] ?? null, { ...pending?.[1], animate: false });
    this.askForModels();
  }

  // Day turns to night (or night to day) behind a short fade of the view: it dims to the colour of the coming
  // light, the room, the view outside and the city are rebuilt out of sight, and the new light fades in once it
  // has been drawn. The fade is a CSS layer, so it keeps moving while the rebuild holds up the page.
  dusk(night) {
    clearTimeout(this.duskTimer); cancelAnimationFrame(this.duskFrame);
    if (!this.veil) { this.veil = document.createElement('div'); this.veil.className = 'scene-veil'; }
    if (!this.veil.isConnected) this.container.append(this.veil);
    this.veil.style.background = night ? '#070a13' : '#f2e9d8';
    this.veil.classList.add('on');
    this.duskTimer = setTimeout(() => {
      if (this.destroyed || this.failed) return;
      this.finishAnimations(); this.buildScenery(); this.syncAll(); this.requestFrame();
      // The first frames of the new light compile its materials and can hold the page up for a moment or two: the
      // light comes up once frames run smoothly again (six in a row, none held up), or three seconds after the
      // first new frame whatever happens. Clock time, not the frame's start time, so a held-up frame counts.
      let first = 0, last = 0, smooth = 0;
      const settle = () => {
        if (this.destroyed) return;
        const now = performance.now();
        if (!first) first = now; else smooth = now - last < 100 ? smooth + 1 : 0;
        last = now;
        if (smooth >= 6 || now - first > 3000) this.veil.classList.remove('on'); else this.duskFrame = requestAnimationFrame(settle);
      };
      this.duskFrame = requestAnimationFrame(settle);
    }, 560);
  }

  // The models made in Blender (see models.js) arrive after the table is set. Each file replaces the plain
  // shapes it covers; a file that does not arrive leaves them as they are.
  askForModels() {
    const arrive = (names, dress) => Promise.all(names.map(loadModels)).then(loaded => {
      if (!loaded.some(Boolean) || this.destroyed || this.failed) return;
      dress(); this.requestFrame();
    }).catch(error => console.warn('The models could not be placed.', error));
    arrive(['pieces'], () => {
      for (const entry of this.tokens.values()) { const fresh = this.tokenModel(...entry.look); entry.mesh.clear(); entry.mesh.add(...fresh.children); }
      this.tiles.forEach((tile, index) => { if (tile.houses) this.rebuildBuildings(index, tile.houses); });
      this.supplyKey = ''; this.dressDice(); this.syncAll();
    });
    arrive(['tableset', 'room'], () => {
      this.dressBoard(); this.dressBank();
      this.finishAnimations(); this.buildScenery(); this.syncAll();
    });
    arrive(['city'], () => {
      this.rebuildCity();
      // The view from the windows uses the same houses and landmarks.
      this.outside?.rebuild();
    });
  }

  // The 3D city on the map (city.js), built again when its models arrive or the city detail setting changes.
  rebuildCity() {
    this.city?.dispose();
    this.city = buildCity(this); this.city.setNight(this.night);
    this.requestFrame();
  }

  fail(error) {
    if (this.failed || this.destroyed) return;
    this.failed = true; cancelAnimationFrame(this.frame); this.frame = 0;
    try { this.renderer?.dispose(); } catch {}
    this.renderer?.domElement?.remove();
    this.callbacks.onError?.(error);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight('#fff3e0', '#3b2e22', .5); this.scene.add(this.hemi);
    // A pendant lamp over the table: warm, soft-edged, and the only shadow caster.
    this.lamp = new THREE.SpotLight('#ffe6c4', 3.4, 0, .62, .75, 0);
    this.lamp.position.set(-2.5, 22, 5); this.lamp.target.position.set(0, 0, .8);
    this.lamp.castShadow = true; this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.camera.near = 8; this.lamp.shadow.camera.far = 64; this.lamp.shadow.bias = -.0003; this.lamp.shadow.normalBias = .015; this.lamp.shadow.radius = 3;
    this.scene.add(this.lamp, this.lamp.target);
    const fill = new THREE.DirectionalLight('#cfdcec', .35); fill.position.set(9, 8, -12); this.scene.add(fill);
  }

  buildEnvironment() {
    // A small room of soft light panels for reflections on metal, dice and the board's varnish.
    const room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.BoxGeometry(40, 20, 40), new THREE.MeshBasicMaterial({ color: '#3b332c', side: THREE.BackSide })));
    for (const [color, x, y, z, w, h, d] of [['#fff6e8', 0, 9.5, 0, 10, .2, 10], ['#ffdcb0', -19, 4, 0, .2, 5, 14], ['#c9dcf0', 19, 5, 4, .2, 6, 10], ['#f4ead8', 0, 4, -19, 16, 4, .2]]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color })); panel.position.set(x, y, z); room.add(panel);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(room, .04);
    this.scene.environment = this.envTarget.texture; this.scene.environmentIntensity = .62;
    pmrem.dispose();
    room.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
  }

  buildPipeline() {
    // Ground-truth ambient occlusion seats every piece on the board; a faint bloom lifts metal highlights.
    try {
      const pipeline = new THREE.RenderPipeline(this.renderer);
      // GTAO samples depth with textureGather, which needs a single-sampled depth buffer.
      const prePass = pass(this.scene, this.camera, { samples: 0 });
      prePass.setMRT(mrt({ output: normalView }));
      // The steam (room.js) is left out of the shading pass: a flat sprite there would print its rectangle.
      const solid = new THREE.Layers(); solid.set(0); prePass.setLayers(solid); this.camera.layers.enable(STEAM_LAYER);
      const aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), this.camera);
      aoPass.resolutionScale = .5; aoPass.radius.value = .3; aoPass.thickness.value = .6;
      const scenePass = pass(this.scene, this.camera, { samples: 4 });
      scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r);
      const color = scenePass.getTextureNode('output');
      pipeline.outputNode = color.add(bloom(color, .12, .35, .92));
      this.pipeline = pipeline;
    } catch (error) {
      console.warn('Post-processing unavailable; rendering directly.', error);
      this.pipeline = null;
    }
  }

  material(key, make) {
    if (!this.materials.has(key)) this.materials.set(key, make());
    return this.materials.get(key);
  }
  standard(color, { metalness = 0, roughness = .7, ...extra } = {}) {
    return this.material(JSON.stringify(['s', color, metalness, roughness, extra]), () => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra }));
  }
  physical(color, options = {}) {
    return this.material(JSON.stringify(['p', color, options]), () => new THREE.MeshPhysicalMaterial({ color, ...options }));
  }
  // The map for the frame on the wall (room.js), painted once.
  wallMap() { return this.texture('wallmap', () => wallMapCanvas(matchMedia('(pointer: coarse)').matches ? 1024 : 2048)); }
  texture(key, make, srgb = true) {
    if (!this.textures.has(key)) this.textures.set(key, toTexture(make(), srgb));
    return this.textures.get(key);
  }
  geometry(key, make) {
    if (!this.geometries.has(key)) this.geometries.set(key, make());
    return this.geometries.get(key);
  }
  mesh(parent, geometry, material, position = [0, 0, 0], shadow = true) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position); mesh.castShadow = shadow; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  shape(parent, type, args, material, position) { return this.mesh(parent, this.geometry(type + JSON.stringify(args), () => type === 'RoundedBox' ? roundedBox(...args) : new THREE[type](...args)), material, position); }
  cylinder(parent, args, material, position) { return this.shape(parent, 'CylinderGeometry', args, material, position); }
  sphere(parent, radius, material, position, scale) { const mesh = this.shape(parent, 'SphereGeometry', [radius, 32, 20], material, position); if (scale) mesh.scale.set(...scale); return mesh; }
  rbox(parent, size, material, position, radius = .02) { return this.shape(parent, 'RoundedBox', [...size, radius, 3], material, position); }
  lathe(parent, profile, material, position, segments = 40) { return this.mesh(parent, this.geometry('lathe' + JSON.stringify(profile) + segments, () => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), segments)), material, position); }
  // A flat printed sheet, face up, with its texture's top pointing to local +z.
  sheet(parent, width, height, map, position, extra = {}) {
    const mesh = this.mesh(parent, this.geometry('plane' + width + ':' + height, () => new THREE.PlaneGeometry(width, height)), this.material('sheet' + map.uuid + JSON.stringify(extra), () => new THREE.MeshStandardMaterial({ map, roughness: .78, ...extra })), position, false);
    mesh.rotation.set(-PI / 2, 0, PI);
    return mesh;
  }
  clearGroup(group) {
    for (const child of [...group.children]) {
      child.traverse(object => { if (object.userData.ownGeometry) object.geometry?.dispose(); if (object.userData.ownMap) object.material?.map?.dispose(); if (object.userData.ownMaterial) object.material?.dispose(); });
      child.removeFromParent();
    }
  }

  scenery() { return SCENERIES[this.options.scenery] ? this.options.scenery : 'table'; }
  seats() { return SCENERIES[this.scenery()].seats; }

  // Everything around the board. Rebuilt when the scenery, the tabletop or the time of day changes.
  buildScenery() {
    const theme = this.options.theme === 'dark' ? 'dark' : 'light', scenery = this.scenery();
    if (this.set) this.clearGroup(this.set); else { this.set = new THREE.Group(); this.scene.add(this.set); }
    this.outside = null;
    // Places are laid out for one scenery: they are dealt again for the next.
    for (const [id, station] of this.stations) { this.clearGroup(station.group); station.group.removeFromParent(); this.stations.delete(id); clearTimeout(this.characters.get(id)?.timer); this.characters.delete(id); }
    const seats = SCENERIES[scenery].seats;
    this.bankGroup.visible = this.supply.visible = seats;
    let room;
    if (scenery === 'blank') {
      room = BLANK[theme];
      const floor = this.mesh(this.set, this.geometry('floor', () => new THREE.PlaneGeometry(160, 160)), this.standard(room.floor, { roughness: 1 }), [0, 0, 0], false);
      floor.rotation.x = -PI / 2;
    } else {
      const auto = !TABLES[this.options.palette];
      room = ROOMS[auto ? (theme === 'dark' ? 'night' : 'day') : theme];
      this.outside = buildRoom(this, this.set, { kind: auto ? (theme === 'dark' ? 'midnight' : 'linen') : TABLES[this.options.palette], night: theme === 'dark', plain: this.options.view === 'plain', woodCanvas, noiseCanvas }).outside;
    }
    // The room's windows look out a long way (outside.js); the blank floor needs no far view.
    this.camera.far = scenery === 'blank' ? 420 : 16000; this.camera.updateProjectionMatrix();
    this.scene.background = new THREE.Color(room.background);
    this.scene.fog = new THREE.Fog(room.background, 34, 70);
    this.lamp.intensity = room.lamp; this.hemi.intensity = room.ambient; this.scene.environmentIntensity = room.env;
    // After dark the city switches its lights on.
    this.night = theme === 'dark'; this.city?.setNight(this.night);
    if (SCENERIES[scenery].blobs && !this.kitAsked) { this.kitAsked = true; this.loadKit().catch(error => console.warn('The blob characters could not be loaded.', error)); }
  }

  // A chair drawn up to a player's place, with a cushion in their colour.
  chair(color) {
    const group = new THREE.Group(), wood = this.physical('#3a2619', { roughness: .45, clearcoat: .4 }), y = -TABLE.floor, seat = 10.6;
    const made = model('Chair', name => name === 'Cushion' ? this.standard(color, { roughness: .92 }) : null);
    if (made) { group.add(made); return group; }
    this.rbox(group, [7.4, .7, 7], wood, [0, y + seat, 0], .12);
    this.rbox(group, [6.6, .6, 6.2], this.standard(color, { roughness: .92 }), [0, y + seat + .6, .1], .25);
    // A back of three slats under a curved top rail, on legs that splay a little.
    this.rbox(group, [7.6, 1.7, .8], wood, [0, y + seat + 9, -3.2], .2);
    for (const x of [-2, 0, 2]) this.rbox(group, [1.1, 7.2, .4], wood, [x, y + seat + 4.6, -3.2], .1);
    for (const x of [-3.2, 3.2]) {
      this.rbox(group, [.8, seat + 9.6, .8], wood, [x, y + (seat + 9.6) / 2, -3.2], .08); this.rbox(group, [.8, seat, .8], wood, [x, y + seat / 2, 3.05], .08);
      this.rbox(group, [.5, .6, 5.6], wood, [x, y + 4, 0], .06);
    }
    return group;
  }

  buildBoard() {
    const size = matchMedia('(pointer: coarse)').matches ? 2048 : 4096;
    const print = this.texture('board', () => paintBoard(size));
    const paper = this.texture('paper', () => noiseCanvas(512, .6), false);
    paper.wrapS = paper.wrapT = THREE.RepeatWrapping; paper.repeat.set(10, 10);
    // Pressed board: navy cloth edges, a varnished paper face.
    this.mesh(this.board, roundedBox(W, TOP, W, .025, 2), this.standard('#1e2a35', { roughness: .85 }), [0, TOP / 2 - .003, 0]);
    const face = this.mesh(this.board, new THREE.PlaneGeometry(W - .01, W - .01), new THREE.MeshPhysicalMaterial({ map: print, roughness: .55, clearcoat: .3, clearcoatRoughness: .35, bumpMap: paper, bumpScale: .35 }), [0, TOP + .0006, 0], false);
    face.rotation.x = -PI / 2;
    this.faceMaterial = face.material; this.buildRelief();
    // A lacquered frame with brass corners holds the board.
    const lacquer = this.physical('#16283a', { roughness: .32, clearcoat: .8, clearcoatRoughness: .2 }), brass = this.standard('#c9a24a', { metalness: .9, roughness: .32 });
    const frame = this.boardFrame = new THREE.Group(); this.board.add(frame);
    for (const [x, z, w, d] of [[0, HALF + FRAME / 2, W + 2 * FRAME, FRAME], [0, -HALF - FRAME / 2, W + 2 * FRAME, FRAME], [HALF + FRAME / 2, 0, FRAME, W], [-HALF - FRAME / 2, 0, FRAME, W]]) this.rbox(frame, [w, RAIL, d], lacquer, [x, RAIL / 2, z], .03);
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.rbox(frame, [FRAME + .05, RAIL + .025, FRAME + .05], brass, [x * (HALF + FRAME / 2), (RAIL + .025) / 2, z * (HALF + FRAME / 2)], .035);
    for (const [x, z, w, d] of [[0, HALF + .014, W, .026], [0, -HALF - .014, W, .026], [HALF + .014, 0, .026, W], [-HALF - .014, 0, .026, W]]) this.shape(frame, 'BoxGeometry', [w, .012, d], brass, [x, RAIL, z]);
    this.dressBoard();
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const square of BOARD) {
      const at = pointAt(square.index), corner = square.index % 10 === 0, side = sideOf(square.index);
      const [w, d] = corner ? [CORNER, CORNER] : side % 2 ? [CORNER, 1] : [1, CORNER];
      const hit = new THREE.Mesh(new THREE.BoxGeometry(w, .06, d), hidden); hit.position.set(at.x, TOP, at.z); hit.userData.space = square.index; hit.userData.ownGeometry = true;
      this.board.add(hit);
      const buildings = new THREE.Group(); buildings.position.set(at.x, 0, at.z); buildings.rotation.y = tileYaw(square.index); this.board.add(buildings);
      this.tiles.push({ hit, buildings, houses: 0, stamp: null, size: [w, d] });
    }
    this.selection = this.frameMesh('#f3c969', 1);
    this.selection.material.opacity = .55;
    this.hover = this.frameMesh('#ffffff', 1); this.hover.visible = false;
  }

  // The moulded frame from the table set, in place of the plain rails.
  dressBoard() {
    const made = model('BoardFrame');
    if (made) { this.clearGroup(this.boardFrame); this.boardFrame.add(made); }
  }

  frameMesh(color, scale) {
    const map = this.texture('frame', () => glowCanvas(false));
    const material = new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const mesh = new THREE.Mesh(this.geometry('unitPlane', () => new THREE.PlaneGeometry(1, 1)), material);
    mesh.rotation.x = -PI / 2; mesh.scale.setScalar(scale); mesh.renderOrder = 2; mesh.userData.ownMaterial = false;
    this.effects.add(mesh);
    return mesh;
  }
  placeFrame(mesh, index) {
    const at = pointAt(index), [w, d] = this.tiles[index].size;
    mesh.position.set(at.x, TOP + .004, at.z); mesh.scale.set(w, d, 1); mesh.visible = true;
  }
  // A brief glow on a space, so a landing, purchase or rent is easy to spot.
  pulse(index, color = '#ffd27a', duration = 900) {
    const mesh = this.frameMesh(color, 1); this.placeFrame(mesh, index);
    return this.schedule(0, duration, { tick: progress => { mesh.material.opacity = Math.sin(progress * PI) * 1.4; }, finish: () => { mesh.removeFromParent(); mesh.material.dispose(); } });
  }

  // The map in the middle raised into Istanbul's hills (terrain.js), the print lying on it in register; it wins the
  // depth test where it meets the flat face at its border. Built again, or left out, when the relief setting changes.
  buildRelief() {
    if (this.relief) { this.relief.geometry.dispose(); this.relief.removeFromParent(); this.relief = null; }
    const geometry = reliefGeometry(W - .01);
    if (!geometry) return;
    this.reliefMaterial ??= Object.assign(this.faceMaterial.clone(), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.relief = this.mesh(this.board, geometry, this.reliefMaterial, [0, 0, 0], false);
  }
  // The relief setting: the map raised or laid flat, and what stands on it moved to the ground's new height.
  applyRelief() {
    this.finishAnimations();
    setRelief(this.options.relief !== false);
    this.buildRelief();
    for (const [deck, spec] of Object.entries(DECKS)) this.decks[deck]?.group.position.setY(groundAt(spec.x, spec.z));
    for (const die of this.dice) die.position.y = groundAt(die.position.x, die.position.z) + DIE / 2;
    this.rebuildCity();
  }

  buildDecks() {
    this.decks = {};
    for (const [deck, spec] of Object.entries(DECKS)) {
      const back = this.texture('back:' + deck, () => cardBackCanvas(deck));
      const edge = this.standard('#efe8d8', { roughness: .8 });
      const group = new THREE.Group(); group.position.set(spec.x, groundAt(spec.x, spec.z), spec.z); group.rotation.y = DECK_YAW; this.pieces.add(group);
      const stack = this.mesh(group, this.geometry('deckBox', () => new THREE.BoxGeometry(CARD.w, 1, CARD.h)), [edge, edge, this.material('deckTop' + deck, () => new THREE.MeshStandardMaterial({ map: back, roughness: .6 })), edge, edge, edge]);
      this.decks[deck] = { group, stack, count: -1 };
    }
  }
  setDeck(deck, count) {
    const entry = this.decks[deck];
    if (entry.count === count) return;
    entry.count = count;
    const height = Math.max(.004, count * CARD.t);
    entry.stack.scale.y = height; entry.stack.position.y = height / 2;
    entry.height = height;
  }

  // The banker's box: banknotes in seven slots along the back, houses and hotels in two compartments in front.
  buildBank() {
    const group = new THREE.Group(); group.position.copy(BANK); this.pieces.add(group);
    const wood = this.physical('#553623', { roughness: .45, clearcoat: .5 }), baize = this.standard('#1f3a34', { roughness: 1 }), w = 4.76, d = 2.76;
    const tray = this.bankTray = new THREE.Group(); group.add(tray);
    this.rbox(tray, [w, .08, d], wood, [0, .04, 0], .02);
    this.shape(tray, 'BoxGeometry', [w - .16, .012, d - .16], baize, [0, .084, 0]).castShadow = false;
    for (const side of [-1, 1]) { this.rbox(tray, [w, .24, .08], wood, [0, .12, side * (d / 2 - .04)], .02); this.rbox(tray, [.08, .24, d], wood, [side * (w / 2 - .04), .12, 0], .02); }
    this.rbox(tray, [w - .1, .2, .06], wood, [0, .1, -.37], .015); this.rbox(tray, [.06, .2, 1.64], wood, [.5, .1, .48], .015);
    for (let i = 1; i < 7; i++) this.rbox(tray, [.05, .18, .9], wood, [-2.28 + i * (4.56 / 7), .09, -.85], .015);
    this.dressBank();
    // One stack per denomination, highest on the left as the banker sees it.
    DENOMS.forEach((value, i) => {
      const stack = this.noteStack(value, 30);
      stack.position.set(-1.95 + i * (4.56 / 7), .09, -.85); stack.rotation.y = PI / 2; stack.scale.set(.72, 1, .72);
      group.add(stack);
    });
    this.bankGroup = group;
    this.supply = new THREE.Group(); this.supply.position.set(0, .09, 0); group.add(this.supply);
    this.supplyKey = '';
    this.potGroup = new THREE.Group(); this.pieces.add(this.potGroup); this.potShown = -1;
  }
  dressBank() {
    const made = model('BankBox');
    if (made) { this.clearGroup(this.bankTray); this.bankTray.add(made); }
  }
  setSupply(houses, hotels) {
    const key = houses + ':' + hotels;
    if (this.supplyKey === key) return;
    this.supplyKey = key; this.clearGroup(this.supply);
    for (let i = 0; i < houses; i++) { const house = this.houseModel(false); house.position.set(-.915 + ((i % 8) - 3.5) * .3, 0, .48 + (Math.floor(i / 8) - 1.5) * .38); this.supply.add(house); }
    for (let i = 0; i < hotels; i++) { const hotel = this.houseModel(true); hotel.position.set(1.415 + ((i % 4) - 1.5) * .43, 0, .48 + (Math.floor(i / 4) - 1) * .46); this.supply.add(hotel); }
  }
  setPot(amount) {
    if (this.potShown === amount) return;
    this.potShown = amount; this.clearGroup(this.potGroup);
    this.notesFor(amount).forEach((value, i) => { const note = this.note(value); note.position.set(POT.x + .5 + spread(.1), TOP + .002 + i * .0036, POT.z + .45 + spread(.1)); note.rotation.y = PI / 4 + spread(.4); this.potGroup.add(note); });
  }

  noteStack(value, count) {
    const top = this.texture('note:' + value, () => noteCanvas(value));
    const side = this.standard(NOTE_COLORS[value], { roughness: .9 });
    const face = this.material('noteTop' + value, () => new THREE.MeshStandardMaterial({ map: top, roughness: .82 }));
    const height = Math.max(.003, count * .0035);
    const mesh = new THREE.Mesh(this.geometry('noteBox', () => new THREE.BoxGeometry(NOTE.w, 1, NOTE.h)), [side, side, face, side, side, side]);
    mesh.scale.y = height; mesh.position.y = height / 2; mesh.castShadow = mesh.receiveShadow = true;
    const group = new THREE.Group(); group.add(mesh); group.userData.height = height;
    return group;
  }
  // One loose banknote, for wallets, the pot and payments in flight.
  note(value) {
    const top = this.texture('note:' + value, () => noteCanvas(value));
    const side = this.standard(NOTE_COLORS[value], { roughness: .9 });
    const face = this.material('noteTop' + value, () => new THREE.MeshStandardMaterial({ map: top, roughness: .82 }));
    const mesh = new THREE.Mesh(this.geometry('note', () => new THREE.BoxGeometry(NOTE.w, .0034, NOTE.h)), [side, side, face, side, side, side]);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  // How a sum is held at the start: a few small notes for change, the rest in large ones.
  breakdown(cash) {
    const counts = Object.fromEntries(DENOMS.map(value => [value, 0]));
    let rest = Math.max(0, Math.round(cash));
    for (const [value, keep] of [[1, 5], [5, 5], [10, 5], [20, 6], [50, 2], [100, 2]]) { const take = Math.min(keep, Math.floor(rest / value)); counts[value] += take; rest -= take * value; }
    for (const value of DENOMS) { const take = Math.floor(rest / value); counts[value] += take; rest -= take * value; }
    return counts;
  }
  // The exact notes for a sum, largest first.
  notesFor(amount) {
    const notes = [];
    let rest = Math.max(0, Math.round(amount));
    for (const value of DENOMS) while (rest >= value) { notes.push(value); rest -= value; }
    return notes;
  }
  walletTotal(wallet) { return DENOMS.reduce((sum, value) => sum + value * (wallet[value] || 0), 0); }
  // Take the exact notes for a payment out of a wallet, breaking a larger note into change when needed.
  pickNotes(wallet, amount) {
    if (this.walletTotal(wallet) < amount) return null;
    for (let guard = 0; guard < 24; guard++) {
      const take = {};
      let rest = amount;
      for (const value of DENOMS) { const count = Math.min(wallet[value], Math.floor(rest / value)); if (count) { take[value] = count; rest -= count * value; } }
      if (!rest) { for (const value in take) wallet[value] -= take[value]; return take; }
      const big = [...DENOMS].reverse().find(value => value > rest && wallet[value]) ?? DENOMS.find(value => value > 1 && wallet[value]);
      if (!big) return null;
      wallet[big]--;
      let change = big;
      for (const value of DENOMS.slice(DENOMS.indexOf(big) + 1)) while (change >= value) { wallet[value]++; change -= value; }
    }
    return null;
  }
  // Where a note of this value is picked up or put down for a payer or payee.
  noteSpot(who, value) {
    if (who === 'pot') return POT.clone().add(new THREE.Vector3(.5, .08, .45));
    const station = who && this.stations.get(who);
    if (station) { station.money.updateWorldMatrix(true, false); return station.money.localToWorld(new THREE.Vector3(([...DENOMS].reverse().indexOf(value) - 3) * .92, .12, 0)); }
    // No place at a table: a player's money is at their piece, and the bank's is up above the board.
    const token = who && this.tokens.get(who);
    if (token) return token.mesh.position.clone().setY(TOP + .95);
    if (!this.bankGroup.visible) return new THREE.Vector3(0, 4.6, .4);
    this.bankGroup.updateWorldMatrix(true, false);
    return this.bankGroup.localToWorld(new THREE.Vector3(-1.95 + DENOMS.indexOf(value) * (4.56 / 7), .28, -.85));
  }
  // True where notes and cards can be seen lying: the pot, a player's place, the bank's tray.
  solid(who) { return who === 'pot' || (who ? this.stations.has(who) : this.bankGroup.visible); }

  houseModel(hotel) {
    const made = model(hotel ? 'Hotel' : 'House');
    if (made) return made;
    const geometry = this.geometry(hotel ? 'hotel' : 'house', () => hotel ? gable(.42, .17, .27, .22) : gable(.17, .12, .2, .2));
    const material = hotel ? this.physical('#b3352b', { roughness: .32, clearcoat: .6, clearcoatRoughness: .25 }) : this.physical('#2e7a48', { roughness: .32, clearcoat: .6, clearcoatRoughness: .25 });
    const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  rebuildBuildings(index, houses, drop = false) {
    const tile = this.tiles[index];
    this.clearGroup(tile.buildings); tile.houses = houses;
    // Buildings stand on the colour band at the inner edge of the space.
    const inner = -CORNER / 2 + CORNER * .11;
    if (houses === 5) { const hotel = this.houseModel(true); hotel.position.set(0, TOP, inner); tile.buildings.add(hotel); }
    else for (let n = 0; n < houses; n++) { const house = this.houseModel(false); house.position.set((n - (houses - 1) / 2) * .225, TOP, inner); tile.buildings.add(house); }
    if (drop && houses) {
      const piece = tile.buildings.children.at(-1);
      this.schedule(0, 520, { tick: progress => { piece.position.y = TOP + (1 - ease(progress)) * 1.4 + Math.sin(progress * PI) * .05; }, finish: () => { piece.position.y = TOP; } });
    }
  }

  ownerStamp(index, owner, mortgaged) {
    const tile = this.tiles[index];
    tile.stamp?.removeFromParent(); tile.stamp = null;
    if (!owner) return;
    // Stamped in the empty middle of the space, between its name and its price, as ink on the print: no shine of
    // its own and no glow, so it lights like the rest of the board by day and by night. Every space is stamped by
    // hand, a little crooked and a little off its middle, the same way each time it is drawn. Under a mortgage the
    // owner's stamp sits higher and fainter, and the red one goes across below it.
    const lang = this.options.lang === 'tr' ? 'tr' : 'en', wear = index % 3, color = owner.color || '#69817a';
    let seed = 4219 + index * 104729;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const turn = rand() < .5 ? -1 : 1, tilt = turn * (.02 + rand() * .07), dx = (rand() - .5) * .07, dz = (rand() - .5) * .09;
    const stamp = new THREE.Group(), at = pointAt(index); stamp.position.set(at.x, TOP + .0016, at.z); stamp.rotation.y = tileYaw(index) + PI;
    // In the group the middle of the board is +z and the outer edge -z; the print reads from the outer edge.
    const ink = (key, draw, w, h, tint, opacity, x, z, angle, order) => {
      if (!this.textures.has(key)) this.textures.set(key, toTexture(draw(), false));
      const mask = this.textures.get(key);
      const geometry = this.geometry(`stamp${w}:${h}`, () => new THREE.PlaneGeometry(w / STAMP_PX, h / STAMP_PX));
      const material = this.material(['stamp', mask.uuid, tint, opacity].join('|'), () => new THREE.MeshStandardMaterial({ color: tint, alphaMap: mask, opacity, roughness: .62, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const mesh = this.mesh(stamp, geometry, material, [x, order * .0004, z], false); mesh.rotation.set(-PI / 2, 0, PI + angle); mesh.renderOrder = order;
    };
    ink(['stamp', owner.name, lang, wear].join('|'), () => ownerStampMask(owner.name, lang, wear), 560, 300, color, mortgaged ? .74 : 1, dx, (mortgaged ? -.2 : -.255) + dz * (mortgaged ? .5 : 1), tilt, 1);
    if (mortgaged) ink(['mortgage', lang, wear].join('|'), () => mortgageStampMask(lang, wear), 420, 112, RED, .95, (rand() - .5) * .08, -.45 + (rand() - .5) * .04, -turn * (.03 + rand() * .06), 2);
    this.board.add(stamp);
    tile.stamp = stamp;
  }

  // One of the materials a piece can be made of (PIECE_MATERIALS in cosmetics.js), in three tones: the material
  // itself, a darker one for recessed details and a lighter one for highlights. 'enamel' is the player's colour.
  pieceMaterial(id, color, tone = 'body') {
    const spec = PIECE_LOOKS[id] || PIECE_LOOKS.pewter, [body, dark, pale] = spec.tones.map(value => value === 'player' ? color : value);
    const [hex, roughness] = { body: [body, spec.roughness], dark: [dark, Math.min(1, spec.roughness + .12)], pale: [pale, Math.max(.06, spec.roughness - .12)] }[tone];
    return this.physical(hex, spec.metal ? { metalness: 1, roughness } : { roughness, clearcoat: spec.coat, clearcoatRoughness: .1 });
  }

  // finish is the body's material; trim the details' ('auto': darker and lighter tones of the body); base the
  // stand's ('auto': the player's colour in enamel under a metal body, ivory under any other).
  tokenModel(kind, color, finish = 'pewter', trim = 'auto', base = 'auto') {
    const group = new THREE.Group(); group.rotation.order = 'YXZ';
    if (!PIECE_LOOKS[finish]) finish = 'pewter';
    const detail = PIECE_LOOKS[trim] ? trim : finish, own = detail === finish;
    const metal = this.pieceMaterial(finish, color);
    const dark = this.pieceMaterial(detail, color, 'dark');
    const pale = this.pieceMaterial(detail, color, own ? 'pale' : 'body');
    const enamel = PIECE_LOOKS[base] ? this.pieceMaterial(base, color) : PIECE_LOOKS[finish].metal ? this.pieceMaterial('enamel', color) : this.physical('#efe9dc', { roughness: .25, clearcoat: 1, clearcoatRoughness: .1 });
    // The cast piece from Blender, in this player's metal or enamel. Its creases are darkened by a baked shade.
    const shaded = material => this.material('shaded' + material.uuid, () => { const copy = material.clone(); copy.vertexColors = true; return copy; });
    const made = model('Token_' + (TOKEN_KINDS.includes(kind) ? kind : 'ferry'), (name, mesh) => {
      const material = { TokenBody: metal, TokenDark: dark, TokenPale: pale, TokenBase: enamel }[name] || (name === 'TokenGlass' ? this.physical('#ffd98a', { roughness: .2, emissive: '#ffb347', emissiveIntensity: .7, transparent: true, opacity: .9 }) : null);
      return material && mesh.geometry.hasAttribute('color') ? shaded(material) : material;
    });
    if (made) { group.add(made); return group; }
    this.lathe(group, [[0, 0], [.2, 0], [.216, .018], [.216, .05], [.196, .072], [.16, .083], [.15, .105], [0, .105]], enamel, [0, 0, 0]);
    const body = new THREE.Group(); body.position.y = .105; group.add(body);
    if (kind === 'cat') {
      this.lathe(body, [[0, 0], [.125, 0], [.15, .06], [.14, .17], [.09, .29], [0, .33]], metal, [0, 0, -.01]);
      this.sphere(body, .115, metal, [0, .4, .03], [1.06, .92, .96]);
      for (const side of [-1, 1]) {
        const ear = this.cylinder(body, [0, .048, .11, 16], metal, [side * .07, .5, .02]); ear.rotation.z = side * -.28;
        this.sphere(body, .017, dark, [side * .046, .425, .128]);
        this.shape(body, 'CapsuleGeometry', [.03, .12, 6, 14], metal, [side * .05, .09, .115]);
        this.sphere(body, .034, metal, [side * .05, .025, .14], [1, .7, 1.25]);
      }
      this.sphere(body, .045, pale, [0, .374, .125], [1.3, .78, .8]);
      const tail = this.shape(body, 'TorusGeometry', [.12, .026, 10, 28, PI * 1.25], metal, [.03, .03, -.05]); tail.rotation.set(PI / 2, 0, 2.2);
    } else if (kind === 'tower') {
      this.lathe(body, [[0, 0], [.14, 0], [.14, .03], [.115, .05], [.1, .34], [.12, .36], [.15, .38], [.15, .41], [.12, .42], [.115, .5], [.14, .515], [.14, .53], [0, .53]], metal, [0, 0, 0]);
      this.cylinder(body, [0, .15, .25, 40], pale, [0, .655, 0]);
      this.sphere(body, .02, metal, [0, .79, 0]);
      for (let i = 0; i < 8; i++) { const angle = i * PI / 4; this.rbox(body, [.035, .055, .02], dark, [Math.sin(angle) * .112, .46, Math.cos(angle) * .112], .008).rotation.y = angle; }
    } else if (kind === 'tulip') {
      this.cylinder(body, [.02, .03, .34, 16], metal, [0, .17, 0]);
      for (const side of [-1, 1]) { const leaf = this.sphere(body, .11, metal, [side * .075, .17, 0], [.3, 1.4, .55]); leaf.rotation.z = side * -.5; }
      this.lathe(body, [[0, 0], [.055, .008], [.115, .08], [.128, .17], [.11, .25], [.085, .29], [0, .27]], metal, [0, .33, 0]);
      for (let i = 0; i < 3; i++) { const angle = i * PI * 2 / 3, petal = this.sphere(body, .07, pale, [Math.sin(angle) * .062, .6, Math.cos(angle) * .062], [.8, 1.5, .45]); petal.rotation.y = angle; }
    } else if (kind === 'tea') {
      this.lathe(body, [[0, 0], [.17, 0], [.215, .032], [.205, .044], [.1, .024], [0, .024]], pale, [0, 0, 0]);
      this.lathe(body, [[0, .024], [.08, .024], [.105, .07], [.1, .13], [.068, .21], [.082, .3], [.118, .4], [.108, .4], [0, .385]], metal, [0, 0, 0]);
      const spoon = this.rbox(body, [.018, .3, .014], pale, [.07, .44, 0], .006); spoon.rotation.z = -.28;
    } else if (kind === 'tram') {
      this.rbox(body, [.27, .07, .47], dark, [0, .085, 0], .02);
      this.rbox(body, [.26, .2, .46], metal, [0, .22, 0], .035);
      this.rbox(body, [.24, .04, .44], pale, [0, .335, 0], .015);
      for (const side of [-1, 1]) {
        for (const z of [-.15, -.05, .05, .15]) this.rbox(body, [.02, .075, .07], dark, [side * .124, .245, z], .008);
        this.rbox(body, [.17, .08, .02], dark, [0, .245, side * .224], .008);
        for (const z of [-.13, .13]) { const wheel = this.cylinder(body, [.045, .045, .03, 20], dark, [side * .11, .045, z]); wheel.rotation.z = PI / 2; }
      }
      const pole = this.cylinder(body, [.008, .008, .26, 8], dark, [0, .47, -.05]); pole.rotation.x = .55;
    } else if (kind === 'simit') {
      // A sesame ring standing on its edge in a little cradle.
      this.rbox(body, [.16, .05, .12], dark, [0, .025, 0], .02);
      this.shape(body, 'TorusGeometry', [.165, .078, 24, 56], metal, [0, .255, 0]);
      for (let i = 0; i < 16; i++) {
        const angle = i / 16 * PI * 2 + (i % 2) * .2, ring = .165 + ((i * 7) % 3 - 1) * .035, face = i % 2 ? 1 : -1;
        const seed = this.sphere(body, .013, pale, [Math.cos(angle) * ring, .255 + Math.sin(angle) * ring, face * (Math.sqrt(.078 ** 2 - (ring - .165) ** 2) - .003)], [1, 1.9, .6]);
        seed.rotation.z = angle;
      }
    } else if (kind === 'gull') {
      // A seagull resting on a mooring post.
      this.cylinder(body, [.085, .095, .15, 24], dark, [0, .075, 0]);
      this.sphere(body, .12, metal, [0, .29, -.01], [.85, .78, 1.45]);
      this.sphere(body, .078, metal, [0, .42, .12]);
      const beak = this.cylinder(body, [0, .022, .1, 12], pale, [0, .41, .235]); beak.rotation.x = PI / 2;
      for (const side of [-1, 1]) {
        const wing = this.sphere(body, .11, pale, [side * .095, .32, -.035], [.25, .55, 1.35]); wing.rotation.set(-.22, 0, side * -.32);
        this.sphere(body, .015, dark, [side * .046, .44, .178]);
        this.cylinder(body, [.011, .011, .07, 8], dark, [side * .035, .18, .01]);
      }
      const tail = this.sphere(body, .065, pale, [0, .29, -.18], [.85, .25, 1]); tail.rotation.x = -.35;
    } else if (kind === 'cezve') {
      // A Turkish coffee pot with its long handle.
      this.lathe(body, [[0, 0], [.15, 0], [.168, .03], [.162, .16], [.122, .3], [.116, .33], [.142, .4], [.136, .412], [.11, .35], [0, .345]], metal, [0, 0, 0]);
      this.sphere(body, .05, metal, [0, .395, .132], [.6, .3, 1.1]);
      const handle = this.rbox(body, [.036, .026, .36], dark, [0, .33, -.29], .012); handle.rotation.x = .35;
      const cap = this.cylinder(body, [.024, .024, .03, 16], pale, [0, .395, -.455]); cap.rotation.x = PI / 2 + .35;
    } else if (kind === 'lantern') {
      // A six-sided old-town street lantern with a warm glass.
      const glass = this.physical('#ffd98a', { roughness: .2, emissive: '#ffb347', emissiveIntensity: .7, transparent: true, opacity: .9 });
      this.cylinder(body, [.11, .135, .05, 6], dark, [0, .025, 0]);
      this.cylinder(body, [.104, .104, .26, 6], glass, [0, .18, 0]);
      for (let i = 0; i < 6; i++) { const angle = i * PI / 3; this.rbox(body, [.02, .28, .02], metal, [Math.sin(angle) * .108, .18, Math.cos(angle) * .108], .007); }
      this.cylinder(body, [.124, .124, .025, 6], metal, [0, .318, 0]);
      this.cylinder(body, [.02, .15, .1, 6], metal, [0, .38, 0]);
      this.sphere(body, .03, metal, [0, .45, 0]);
      this.shape(body, 'TorusGeometry', [.035, .01, 8, 20], metal, [0, .49, 0]);
    } else {
      const hull = this.mesh(body, this.geometry('hull', () => new THREE.ExtrudeGeometry(HULL, { depth: .09, bevelEnabled: true, bevelThickness: .02, bevelSize: .015, bevelSegments: 3, curveSegments: 20 })), metal, [0, .115, 0]);
      hull.rotation.x = PI / 2;
      this.rbox(body, [.2, .09, .36], pale, [0, .175, -.03], .02);
      this.rbox(body, [.15, .07, .2], pale, [0, .268, -.06], .018);
      this.cylinder(body, [.036, .044, .15, 24], metal, [0, .385, -.09]);
      this.cylinder(body, [.039, .039, .03, 24], dark, [0, .45, -.09]);
    }
    return group;
  }

  makeDice() {
    this.dice = [];
    const faces = [3, 4, 1, 6, 2, 5];
    const materials = faces.map(value => {
      const map = toTexture(diceFace(value));
      // Ivory plastic. A faint self-light keeps the side faces bright under the overhead lamp; the dark pips stay dark.
      return new THREE.MeshPhysicalMaterial({ map, roughness: .3, metalness: 0, clearcoat: .55, clearcoatRoughness: .12, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .16 });
    });
    // Each die is a holder, so the cube inside it can be changed for the modelled one.
    for (let index = 0; index < 2; index++) {
      const die = new THREE.Group(), cube = new THREE.Mesh(this.geometry('die', () => roundedBox(DIE, DIE, DIE, .055, 4)), materials);
      cube.castShadow = cube.receiveShadow = true; die.add(cube);
      const x = ARENA.x + (index ? .32 : -.32), z = ARENA.z + .5;
      die.position.set(x, groundAt(x, z) + DIE / 2, z);
      die.quaternion.copy(this.diceOrientation(index ? 4 : 3, index));
      this.pieces.add(die); this.dice.push(die);
    }
    this.diceFaces = materials;
    this.dressDice();
  }
  // The modelled die has its pips drilled into it, on the same faces as the printed one.
  dressDice() {
    const ivory = this.physical('#f6f1e4', { roughness: .3, clearcoat: .55, clearcoatRoughness: .12, emissive: '#ffffff', emissiveIntensity: .12 }), pip = this.standard('#1b1a19', { roughness: .45 });
    for (const die of this.dice) {
      const made = model('Die', name => name === 'DiePip' ? pip : ivory);
      if (!made) return;
      die.clear(); die.add(made);
    }
    this.diceFaces?.forEach(material => { material.map?.dispose(); material.dispose(); }); this.diceFaces = null;
  }
  diceOrientation(value, index) {
    const rotation = { 1: [0, 0, 0], 2: [-PI / 2, 0, 0], 3: [0, 0, PI / 2], 4: [0, 0, -PI / 2], 5: [PI / 2, 0, 0], 6: [PI, 0, 0] }[value] || [0, 0, 0];
    const result = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), index ? -.22 : .2).multiply(result);
  }

  // Simulate the whole throw first, until both dice lie still, then choose the starting spin that lands on the
  // rolled faces. If the throw takes longer than the time there is to show it, it is played back a little faster.
  throwDice(values, release, duration) {
    const limit = Math.round(2.6 * SIM_HZ), dt = 1 / SIM_HZ, radius = DIE * .7;
    let steps = limit;
    // What the dice can knock into, each with the height above its foot (y, the board's top if not given) below
    // which it is in the way.
    const obstacles = [...Object.values(DECKS).map(spec => ({ x: spec.x, z: spec.z, r: .95, h: .3, y: groundAt(spec.x, spec.z) })), ...[...this.tokens.values()].map(entry => ({ x: entry.mesh.position.x, z: entry.mesh.position.z, r: .24, h: .8, entry })), ...(this.city?.obstacles() || [])];
    this.boatHold = performance.now() + duration + 500; // ferries wait until the dice have settled
    const aim = new THREE.Vector3(ARENA.x + spread(THROW.spread), 0, ARENA.z + spread(THROW.spread));
    aim.add(release.clone().sub(aim).setY(0).normalize().multiplyScalar(THROW.short));
    const sideways = new THREE.Vector3(-release.z, 0, release.x).normalize();
    const bodies = values.map((value, index) => {
      const p = release.clone().addScaledVector(sideways, index ? .2 : -.2);
      // Time in the air for this lob, then the level speed that carries the die to its landing spot.
      const up = THROW.up + Math.random(), flight = (up + Math.sqrt(up * up + 60 * Math.max(.05, p.y - TOP - radius))) / 30;
      const v = aim.clone().sub(p).setY(0).multiplyScalar((.94 + Math.random() * .12) / flight); v.y = up;
      return { p, v, w: new THREE.Vector3(spread(14), spread(14), spread(14)), q: new THREE.Quaternion(), P: new Float32Array(limit * 3), Q: new Float32Array(limit * 4) };
    });
    // knocks: every time a die strikes something, for the table's sound (the step, a hard hit or a light tap, and how fast).
    const hits = [], knocks = [], roll = new THREE.Vector3(), spin = new THREE.Quaternion(), normal = new THREE.Vector3(), slope = new THREE.Vector3();
    for (let step = 0; step < limit; step++) {
      const drag = 7 * (step > .9 * SIM_HZ ? 3 : 1) * dt;
      for (const body of bodies) {
        const { p, v, w } = body;
        v.y -= 30 * dt; p.addScaledVector(v, dt);
        // The map's hills: a die rests on the ground under it, and on a slope gravity draws it a little downhill.
        const ground = body.floor = groundAt(p.x, p.z) + radius;
        if (p.y <= ground) {
          p.y = ground;
          roll.set(v.z, 0, -v.x).divideScalar(radius);
          if (v.y < -1.2) { knocks.push({ step, kind: 'hit', speed: -v.y }); v.y *= -.4; v.x *= .62; v.z *= .62; w.lerp(roll, .6); w.y += spread(5); }
          else {
            normalAt(p.x, p.z, slope); v.x += 30 * slope.x * dt; v.z += 30 * slope.z * dt;
            v.y = 0; const speed = Math.hypot(v.x, v.z), next = Math.max(0, speed - drag); if (speed > 0) { v.x *= next / speed; v.z *= next / speed; } w.lerp(roll, .35);
          }
        }
        // The dice stay in the arena: an unseen rim turns them back.
        normal.set(p.x - ARENA.x, 0, p.z - ARENA.z);
        const beyond = normal.length() - (ARENA.r - radius);
        if (beyond > 0) { normal.normalize(); const leaving = v.dot(normal); if (leaving > 0) v.addScaledVector(normal, -1.5 * leaving); if (p.y <= body.floor + .01) p.addScaledVector(normal, -Math.min(beyond, .04)); }
        for (const obstacle of obstacles) {
          normal.set(p.x - obstacle.x, 0, p.z - obstacle.z);
          const distance = normal.length(), reach = obstacle.r + radius * .75;
          if (distance >= reach || distance < 1e-4 || p.y - radius > (obstacle.y ?? TOP) + obstacle.h) continue;
          normal.divideScalar(distance); p.addScaledVector(normal, reach - distance);
          const closing = v.dot(normal);
          if (closing < 0) { knocks.push({ step, kind: 'tap', speed: -closing }); v.addScaledVector(normal, -1.5 * closing); w.y += spread(9); if (obstacle.entry) hits.push({ step, entry: obstacle.entry }); }
        }
      }
      const [a, b] = bodies;
      normal.copy(b.p).sub(a.p);
      const gap = normal.length();
      if (gap < radius * 1.6 && gap > 1e-4) {
        normal.divideScalar(gap); a.p.addScaledVector(normal, (gap - radius * 1.6) / 2); b.p.addScaledVector(normal, (radius * 1.6 - gap) / 2);
        const closing = b.v.dot(normal) - a.v.dot(normal);
        // Dice that meet on the table knock; in the air, just out of the hand, they only drift apart.
        if (closing < 0) { if (Math.min(a.p.y - a.floor, b.p.y - b.floor) <= .05) knocks.push({ step, kind: 'tap', speed: -closing }); a.v.addScaledVector(normal, .8 * closing); b.v.addScaledVector(normal, -.8 * closing); }
      }
      for (const body of bodies) {
        const rate = body.w.length();
        if (rate > 1e-5) body.q.premultiply(spin.setFromAxisAngle(roll.copy(body.w).divideScalar(rate), rate * dt));
        // A die tumbling over the table comes down on a new face every quarter turn.
        if (body.p.y <= body.floor + 1e-3) { body.turned = (body.turned || 0) + rate * dt; if (body.turned > PI / 2) { body.turned -= PI / 2; knocks.push({ step, kind: 'tap', speed: rate * radius }); } } else body.turned = 0;
        body.p.toArray(body.P, step * 3); body.q.toArray(body.Q, step * 4);
      }
      if (step > .5 * SIM_HZ && bodies.every(body => body.p.y <= body.floor + 1e-3 && body.v.lengthSq() < 1e-4 && body.w.lengthSq() < .02)) { steps = step + 1; break; }
    }
    const pace = Math.max(1, steps / SIM_HZ * 1000 / Math.max(1, duration));
    // Spin is independent of the starting pose, so this pose is guaranteed to end on the rolled face.
    bodies.forEach((body, index) => { body.start = body.q.clone().invert().multiply(this.diceOrientation(values[index], index)); });
    // A die down on a slope leans with the ground under it.
    const lean = new THREE.Quaternion(), level = new THREE.Quaternion();
    const play = elapsed => {
      const step = Math.min(steps - 1, Math.floor(elapsed * pace / 1000 * SIM_HZ));
      bodies.forEach((body, index) => {
        const die = this.dice[index];
        die.quaternion.fromArray(body.Q, step * 4).multiply(body.start);
        die.position.fromArray(body.P, step * 3);
        const up = die.position.y - groundAt(die.position.x, die.position.z) - radius;
        die.position.y += support(die.quaternion) - radius;
        lean.setFromUnitVectors(UP, normalAt(die.position.x, die.position.z, slope)).slerp(level, Math.min(1, Math.max(0, up / .25)));
        die.quaternion.premultiply(lean);
      });
      while (hits.length && hits[0].step <= step) this.wobble(hits.shift().entry);
    };
    // The knocks in playback time (seconds after the throw), 0..1 strong; knocks of a kind closer than 15 ms are one.
    play.knocks = [];
    for (const { step, kind, speed } of knocks) {
      const at = step / SIM_HZ / pace, strength = Math.min(1, kind === 'hit' ? speed / 10 : speed / 4);
      const near = play.knocks.find(k => k.kind === kind && Math.abs(k.at - at) < .015);
      if (near) near.strength = Math.max(near.strength, strength); else if (strength > .03 && play.knocks.length < 48) play.knocks.push({ at, kind, strength });
    }
    return play;
  }

  wobble(entry) {
    const mesh = entry.mesh;
    this.schedule(0, 520, { tick: progress => { mesh.rotation.x = Math.sin(progress * PI * 4) * (1 - progress) * .24; }, finish: () => { mesh.rotation.x = 0; } });
  }

  // Seats run around the table; the viewer always sits nearest the camera.
  seat(index, count, viewer = 0) {
    const angle = (index - viewer) / count * PI * 2, x = Math.sin(angle), z = Math.cos(angle), reach = 7.95 / Math.max(Math.abs(x), Math.abs(z));
    return new THREE.Vector3(x * reach, 0, z * reach);
  }
  stationAnchor(id, offset = new THREE.Vector3(0, .1, -.15)) {
    const station = this.stations.get(id);
    if (!station) return BANK.clone();
    return station.group.localToWorld(offset.clone());
  }

  ensureStation(player, index, count, viewer) {
    const spot = this.seat(index, count, viewer), place = `${index}:${count}:${viewer}`;
    let station = this.stations.get(player.id);
    if (!station || station.place !== place || station.color !== player.color) {
      if (station) { this.clearGroup(station.group); station.group.removeFromParent(); }
      const group = new THREE.Group(); group.position.copy(spot);
      const toward = Math.abs(spot.x) > Math.abs(spot.z) + .01 ? new THREE.Vector3(-Math.sign(spot.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(spot.z) || -1);
      group.rotation.y = Math.atan2(toward.x, toward.z);
      this.pieces.add(group);
      const glow = new THREE.Mesh(this.geometry('unitPlane', () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: this.texture('glow', () => glowCanvas(true)), color: player.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.rotation.x = -PI / 2; glow.scale.set(7.4, 3.6, 1); glow.position.set(0, .006, -.1); glow.userData.ownMaterial = true; group.add(glow);
      const money = new THREE.Group(); money.position.set(0, 0, -.2); group.add(money);
      const deeds = new THREE.Group(); deeds.position.set(0, 0, .95); group.add(deeds);
      const plate = new THREE.Group(); plate.position.set(0, 0, -1.3); group.add(plate);
      const seat = new THREE.Group(); seat.position.set(0, 0, SEAT_BACK); group.add(seat);
      const chair = this.chair(player.color); chair.position.set(0, 0, 7.95 - TABLE.half - 2.3); group.add(chair);
      // A glass of tea, or a Turkish coffee, stands at the player's right hand.
      const drink = drinkSet(this, this.drinkOf(player.id)); drink.group.position.copy(TEA_AT); drink.setLevel(this.drinkLeft(player.id, drink.kind)); group.add(drink.group);
      station = { group, glow, money, deeds, plate, seat, drink, place, color: player.color, cards: new Map(), wallet: null, moneyKey: '', deedKey: '', plateKey: '', characterKey: '' };
      this.stations.set(player.id, station);
    }
    return station;
  }
  setPlate(station, player, cash) {
    const key = player.name + player.color + player.bankrupt + cash;
    if (station.plateKey === key) return;
    station.plateKey = key; this.clearGroup(station.plate);
    const map = toTexture(plateCanvas(player, cash));
    // A walnut desk plate from Blender (tools/build_tableset.py) with the card in a brass frame on both faces.
    const card = () => new THREE.MeshStandardMaterial({ map, roughness: .6, transparent: Boolean(player.bankrupt), opacity: player.bankrupt ? .45 : 1 });
    map.flipY = false;
    const made = model('NamePlate', name => name === 'PlateCard' ? card() : null);
    if (made) {
      made.traverse(node => { if (node.isMesh && node.material.map === map) node.userData.ownMaterial = node.userData.ownMap = true; });
      station.plate.add(made);
      return;
    }
    // Without it, a folded tent card: two leaning faces meeting at the top.
    map.flipY = true;
    for (const side of [-1, 1]) {
      const face = new THREE.Mesh(this.geometry('plate', () => new THREE.PlaneGeometry(2.0, .5)), new THREE.MeshStandardMaterial({ map, roughness: .7, side: THREE.DoubleSide, transparent: Boolean(player.bankrupt), opacity: player.bankrupt ? .45 : 1 }));
      face.position.set(0, .28, side * .1); face.rotation.set(side * -.34, side > 0 ? 0 : PI, 0); face.castShadow = true; face.receiveShadow = true;
      face.userData.ownMaterial = true; face.userData.ownMap = side > 0; station.plate.add(face);
    }
  }
  // A player's notes, one mesh per note, so every payment visibly adds and removes them. The wallet persists
  // between payments and is only re-dealt when it no longer adds up to the player's cash.
  setMoney(station, cash) {
    if (!station.wallet || this.walletTotal(station.wallet) !== cash) station.wallet = this.breakdown(cash);
    const key = DENOMS.map(value => station.wallet[value]).join();
    if (station.moneyKey === key) return;
    station.moneyKey = key; this.clearGroup(station.money);
    [...DENOMS].reverse().forEach((value, i) => {
      for (let n = 0; n < station.wallet[value]; n++) {
        const jitter = k => Math.sin((i * 131 + n * 17 + k) * 12.9898) * 43758.5453 % 1 * .03;
        const note = this.note(value); note.position.set((i - 3) * .92 + jitter(1), .0018 + n * .0036, jitter(2)); note.rotation.y = PI + jitter(3);
        station.money.add(note);
      }
    });
  }
  // Deeds and Detour passes lie in a row in front of their holder. Cards keep their meshes, so when the row
  // changes they slide to their new places instead of jumping. hold keeps one slot empty for a card in flight.
  setDeeds(station, id, { hold = null } = {}) {
    const view = this.view, owned = Object.keys(view.owners).map(Number).filter(index => view.owners[index] === id).sort((a, b) => a - b);
    const items = [...owned.map(index => ({ key: 'd' + index, index, variant: view.mortgaged[index] ? 'm' : '' })), ...Array.from({ length: view.cards[id] || 0 }, (_, i) => ({ key: 'p' + i, variant: i % 2 ? 'community' : 'chance' }))];
    const total = items.length, gap = Math.min(.64, 6.6 / Math.max(1, total - 1));
    items.forEach((item, order) => { item.slot = new THREE.Vector3((order - (total - 1) / 2) * gap, .004 + order * .0015, 0); });
    const key = items.map(item => item.key + item.variant).join();
    if (station.deedKey === key) return items;
    station.deedKey = key;
    const keep = new Set(items.map(item => item.key));
    for (const [cardKey, mesh] of station.cards) if (!keep.has(cardKey)) { mesh.removeFromParent(); station.cards.delete(cardKey); }
    items.forEach((item, order) => {
      let mesh = station.cards.get(item.key);
      if (mesh && mesh.userData.variant !== item.variant) { mesh.removeFromParent(); mesh = null; }
      if (!mesh) {
        mesh = item.index === undefined
          ? this.sheet(station.deeds, DEED.h * .9, DEED.w * .9, this.texture('back:' + item.variant, () => cardBackCanvas(item.variant)), [0, 0, 0])
          : this.sheet(station.deeds, DEED.w, DEED.h, this.texture(`deed:${item.index}:${item.variant}`, () => deedCanvas(BOARD[item.index], item.variant === 'm')), [0, 0, 0], { roughness: .7 });
        mesh.rotation.z = PI + (order % 2 ? .025 : -.02); mesh.castShadow = true; mesh.userData.variant = item.variant;
        mesh.position.copy(item.slot); station.cards.set(item.key, mesh);
      } else if (!this.options.reducedMotion && !mesh.position.equals(item.slot)) {
        const from = mesh.position.clone(), to = item.slot;
        this.schedule(0, 420, { tick: progress => mesh.position.lerpVectors(from, to, smooth(progress)), finish: () => mesh.position.copy(to) }, true);
      } else mesh.position.copy(item.slot);
      mesh.visible = item.index !== hold;
    });
    return items;
  }

  // Fetch the character kit once and keep its parts by name: Blob_Body, Blob_Eye_L/R, Blob_Mouth, Blob_Hand_L/R,
  // and accessories as 'Hat:1', 'Eye:3', 'Neck:11', 'Chest:2' (the framework's slot numbers, which the cosmetics lists follow).
  async loadKit() {
    const { GLTFLoader } = await import('./vendor/addons/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(KIT.url);
    if (this.destroyed) return;
    // Plain standard materials: the export's sheen, clearcoat and transmission layers cost a lot and barely show at this size.
    const swaps = new Map();
    gltf.scene.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = true;
      const before = node.material;
      // See-through lenses hide the eyes behind them in this pipeline, so glasses keep only their frames.
      if (before.name === 'Mat_Clear_Glass') { node.visible = false; return; }
      if (!swaps.has(before)) swaps.set(before, before.name === 'Mat_Cyber_Visor_Magenta'
        ? new THREE.MeshStandardMaterial({ name: before.name, color: '#d4268c', roughness: .12, metalness: .3 })
        : new THREE.MeshStandardMaterial({ name: before.name, color: before.color, map: before.map, roughness: before.roughness, metalness: before.metalness, emissive: before.emissive, emissiveIntensity: before.emissiveIntensity }));
      node.material = swaps.get(before);
    });
    for (const material of swaps.keys()) material.dispose();
    const parts = {};
    for (const node of gltf.scene.children) {
      const piece = node.name.match(/^Acc_([A-Za-z]+)_(\d+)_/);
      parts[piece ? `${piece[1]}:${Number(piece[2])}` : node.name] = node;
    }
    this.kit = parts;
    for (const station of this.stations.values()) station.characterKey = null;
    if (this.ready && !this.failed) { this.syncAll(); this.requestFrame(); }
  }
  // A clay blob from the Blob Character Framework in the player's colour, wearing their pieces, with stretchy arms
  // ending in the framework's hands. The head group is the whole blob, so turning it to look around turns the face.
  characterModel(player) {
    const kit = this.kit, group = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    group.add(body); body.add(head);
    const clay = this.physical(player.body || BLOB_COLORS[0], { roughness: .58, sheen: .5, sheenRoughness: .45, sheenColor: '#ffffff' });
    const ink = this.standard('#1d1a29', { roughness: .22 });
    const look = new THREE.Group(); look.scale.setScalar(KIT.scale); head.add(look);
    const take = (name, parent = look) => { const node = kit[name]?.clone(); if (node) parent.add(node); return node; };
    take('Blob_Body').material = clay;
    // Eyes and mouth sit in pivots of their own so they can blink and stretch in place.
    const pivot = name => {
      const node = take(name), wrap = new THREE.Group();
      wrap.position.copy(node.position); wrap.quaternion.copy(node.quaternion); node.position.set(0, 0, 0); node.quaternion.identity();
      wrap.add(node); look.add(wrap); node.material = ink;
      return wrap;
    };
    const eyes = ['Blob_Eye_R', 'Blob_Eye_L'].map(pivot);
    const mouth = pivot('Blob_Mouth'), lips = mouth.children[0];
    // Closed, smiling eyes and brows, laid over the framework's face.
    const spots = eyes.map(eye => { eye.userData.open = 1; return eye.position.clone().multiplyScalar(KIT.scale); });
    const arcs = spots.map(at => { const arc = this.shape(head, 'TorusGeometry', [.12, .036, 8, 20, PI], ink, [at.x, at.y - .04, at.z + .03]); arc.rotation.y = Math.atan2(at.x, at.z); return arc; });
    const brows = spots.map(at => {
      const brow = this.rbox(head, [.24, .055, .055], ink, [at.x, at.y + .24, at.z - .03], .027);
      Object.assign(brow.userData, { side: Math.sign(at.x), y: at.y + .24 }); brow.rotation.y = Math.atan2(at.x, at.z);
      return brow;
    });
    const collar = this.standard('#' + new THREE.Color(player.body || BLOB_COLORS[0]).lerp(new THREE.Color('#ffffff'), .62).getHexString(), { roughness: .56 });
    const recolor = { Mat_Bowtie_Purple: this.standard(player.color || '#7d6aa0', { roughness: .48 }), Mat_Collar_Match: collar };
    for (const [slot, list, id] of [['Hat', HATS, player.hat], ['Eye', GLASSES, player.glasses], ['Neck', NECKWEAR, player.neck], ['Chest', BADGES, player.badge]]) {
      take(`${slot}:${list.indexOf(id)}`)?.traverse(mesh => { if (mesh.isMesh) mesh.material = recolor[mesh.material.name] ?? mesh.material; });
    }
    // Arms run from a shoulder to a hand that moves freely; poseArms stretches them every frame. The hand's palm sits on
    // the arm's end point, its fingers carrying on along the arm.
    const arms = [-1, 1].map(side => {
      const shoulder = new THREE.Object3D(); shoulder.position.set(-side * 1.12, 2.5, .05); head.add(shoulder);
      const limb = this.mesh(group, this.geometry('kitLimb', () => new THREE.CylinderGeometry(.25, .32, 1, 20, 1, true)), clay);
      const hand = new THREE.Group(); group.add(hand);
      const palm = take(side > 0 ? 'Blob_Hand_R' : 'Blob_Hand_L', hand); palm.material = clay; palm.scale.setScalar(KIT.scale); palm.position.y = -.38;
      const rest = new THREE.Vector3(-side * 1.45, 1.05, .3);
      return { side, shoulder, limb, hand, rest, pos: rest.clone(), claim: null };
    });
    const top = new THREE.Box3().setFromObject(look).max.y; // hats included: speech bubbles float above
    return { group, body, head, eyes, arcs, brows, mouth, lips, arms, top, mood: 'neutral', base: 'neutral', timer: 0, tag: null };
  }
  // The framework's mouth shapes: Smile, Surprised (an "o") and Smirk; a frown is the smile turned down.
  mouthShape(character, shape, width = 1, height = 1) {
    const weights = character.lips.morphTargetInfluences, index = character.lips.morphTargetDictionary;
    weights.fill(0);
    if (shape === 'smile') weights[index.Smile] = 1;
    else if (shape === 'frown') weights[index.Smile] = -.8;
    else if (shape === 'open') weights[index.Surprised] = 1;
    else if (shape === 'smirk') weights[index.Smirk] = 1;
    character.mouth.scale.set(width, height, 1);
  }
  setCharacter(station, player) {
    if (!this.kit) return null;
    const key = [player.body, player.color, player.hat, player.glasses, player.neck, player.badge].join();
    let character = this.characters.get(player.id);
    if (station.characterKey !== key || !character || character.group.parent !== station.seat) {
      station.characterKey = key; this.clearGroup(station.seat);
      if (character) clearTimeout(character.timer);
      character = this.characterModel(player); station.seat.add(character.group); this.characters.set(player.id, character);
      this.applyMood(character, 'neutral');
    }
    const base = player.bankrupt ? 'sad' : 'neutral';
    if (character.base !== base) { character.base = base; this.applyMood(character, base); }
    return character;
  }
  applyMood(character, mood) {
    const face = MOODS[mood] || MOODS.neutral, arc = face.eye === 'arc', size = face.size ?? 1;
    character.mood = mood;
    character.eyes.forEach(eye => { eye.visible = !arc; eye.userData.open = (face.open ?? 1) * size; eye.scale.set(size, eye.userData.open, 1); });
    character.arcs.forEach(mesh => { mesh.visible = arc; });
    character.brows.forEach(brow => { brow.visible = Boolean(face.brow); if (face.brow) { brow.position.y = brow.userData.y + face.brow[0]; brow.rotation.z = -brow.userData.side * face.brow[1]; } });
    this.mouthShape(character, face.mouth, face.mouthSize?.[0] ?? 1, face.mouthSize?.[1] ?? 1);
    character.head.rotation.z = face.tilt || 0;
    character.body.rotation.x = (face.slump || 0) + (character.base === 'sad' && mood === 'sad' ? .06 : 0);
  }
  // Pull a face for a while, with a bounce, a shake, or the hands (a wave, a hand to the chin), then relax back.
  express(id, mood, duration = 2200) {
    const character = this.characters.get(id);
    if (!character || !MOODS[mood] || this.failed || this.destroyed) return;
    const face = MOODS[mood], tag = {};
    character.tag = tag; this.applyMood(character, mood);
    const own = this.mode === 'seat' && this.seatOwner() === id;
    if (!this.options.reducedMotion) {
      this.schedule(0, 700, {
        tick: (progress, elapsed) => {
          if (character.tag !== tag) return;
          if (face.bounce) character.body.position.y = Math.abs(Math.sin(progress * PI * 2)) * face.bounce * (1 - progress);
          if (face.shake) character.head.rotation.y = Math.sin(elapsed / 45) * .18 * (1 - progress);
        },
        finish: () => { character.body.position.y = 0; },
      }, true);
      for (const [side, point] of [[1, face.arms?.right], [-1, face.arms?.left]]) {
        if (!point || own) continue;
        const amount = face.arms.wiggle || 0, at = new THREE.Vector3(...point);
        this.gesture(id, side, 0, Math.min(duration, 1700), [[.2, at], [.8, at]], { local: true, ambient: true, priority: 1, wiggle: amount ? (pos, progress, elapsed) => { pos.x += Math.sin(elapsed / 85) * amount * Math.sin(progress * PI); } : null });
      }
    }
    clearTimeout(character.timer);
    character.timer = setTimeout(() => { if (character.tag === tag && !this.destroyed) { this.applyMood(character, character.base); this.requestFrame(); } }, duration);
    this.requestFrame();
  }
  // Move one hand through waypoints and back to rest. keys: [[time 0–1, point]], where a point is a world-space
  // Vector3, or a function returning one that the hand follows live (a card in flight). local: points are in
  // the character's own space. Game actions (priority 2) take a hand over from a passing expression (1).
  gesture(id, side, delay, duration, keys, { local = false, ambient = false, priority = 2, wiggle = null } = {}) {
    const character = this.characters.get(id);
    if (!character || this.options.reducedMotion || this.failed || this.destroyed) return;
    const arm = character.arms[side > 0 ? 1 : 0], a = new THREE.Vector3(), b = new THREE.Vector3();
    const toLocal = (point, out) => { out.copy(point); if (!local) character.group.worldToLocal(out); return out; };
    let token = null, path = [];
    this.schedule(delay, duration, {
      begin: () => {
        if (arm.claim?.alive && arm.claim.priority > priority) return;
        token = { priority, alive: true }; arm.claim = token;
        character.group.updateWorldMatrix(true, false);
        path = [[0, arm.pos.clone()], ...keys.map(([time, point]) => [time, typeof point === 'function' ? point : toLocal(point, new THREE.Vector3())]), [1, arm.rest]];
      },
      tick: (progress, elapsed) => {
        if (!token || arm.claim !== token) return;
        character.group.updateWorldMatrix(true, false);
        let i = 0;
        while (i < path.length - 2 && progress >= path[i + 1][0]) i++;
        const [t0, p0] = path[i], [t1, p1] = path[i + 1];
        const from = typeof p0 === 'function' ? toLocal(p0(), a) : p0, to = typeof p1 === 'function' ? toLocal(p1(), b) : p1;
        arm.pos.lerpVectors(from, to, t1 > t0 ? smooth(clamp((progress - t0) / (t1 - t0), 0, 1)) : 1);
        wiggle?.(arm.pos, progress, elapsed);
      },
      finish: () => { if (token && arm.claim === token) { token.alive = false; arm.claim = null; arm.pos.copy(arm.rest); } },
    }, ambient);
  }
  handWorld(id, side, out) {
    const character = this.characters.get(id);
    if (!character) return null;
    character.group.updateWorldMatrix(true, false);
    return character.group.localToWorld(out.copy(character.arms[side > 0 ? 1 : 0].pos));
  }
  // Stretch each arm from its shoulder to its hand.
  poseArms(character) {
    character.group.updateWorldMatrix(true, true);
    for (const arm of character.arms) {
      arm.shoulder.getWorldPosition(shoulderAt); character.group.worldToLocal(shoulderAt);
      reachTo.copy(arm.pos).sub(shoulderAt);
      const length = Math.max(.01, reachTo.length());
      arm.limb.position.copy(shoulderAt).addScaledVector(reachTo, .5);
      arm.limb.quaternion.setFromUnitVectors(UP, reachTo.divideScalar(length));
      arm.limb.scale.set(1, length, 1);
      arm.hand.position.copy(arm.pos); arm.hand.quaternion.copy(arm.limb.quaternion);
    }
  }
  // What each player drinks (the app passes { id: 'tea' | 'coffee' } as options.drinks), and how full it is.
  drinkOf(id) { return this.options.drinks?.[id] === 'coffee' ? 'coffee' : 'tea'; }
  drinkLeft(id, kind) { const entry = this.sipsLeft.get(id); return (entry?.kind === kind ? entry.left : SIPS[kind]) / SIPS[kind]; }
  // A player takes a sip: the glass or cup comes up, tips and goes back a little emptier. An empty one is filled
  // again instead (a fresh glass, a fresh coffee). Returns which of the two happened, which drink it was, and
  // whether there was a place on show to see it at.
  sip(id) {
    const drink = this.stations.get(id)?.drink, type = drink?.kind ?? this.drinkOf(id), entry = this.sipsLeft.get(id);
    const left = entry?.kind === type ? entry.left : SIPS[type], kind = left > 0 ? 'sip' : 'refill', next = left > 0 ? left - 1 : SIPS[type];
    this.sipsLeft.set(id, { kind: type, left: next });
    if (!drink || this.failed || this.destroyed) return { kind, drink: type, seen: false };
    drink.busy?.(); drink.busy = null;
    if (this.options.reducedMotion) { drink.setLevel(next / SIPS[type]); return { kind, drink: type, seen: true }; }
    const glass = drink.glass, rest = () => { glass.position.set(0, drink.rest, 0); glass.rotation.set(0, 0, 0); drink.setLevel(next / SIPS[type]); drink.busy = null; };
    drink.busy = rest;
    this.schedule(0, kind === 'sip' ? 1700 : 1500, {
      tick: progress => {
        if (drink.busy !== rest) return;
        if (kind === 'refill') { drink.setLevel(smooth(clamp((progress - .1) / .75, 0, 1))); return; }
        // Up and back toward the drinker, tipped to the lips, then down again.
        const k = progress < .3 ? smooth(progress / .3) : progress > .7 ? 1 - smooth((progress - .7) / .3) : 1;
        glass.position.set(0, drink.rest + k * 2.1, -k * 1.9); glass.rotation.x = -k * (type === 'coffee' ? .65 : .8);
        if (progress > .55) drink.setLevel(next / SIPS[type]);
      },
      finish: () => { if (drink.busy === rest) rest(); },
    }, true);
    return { kind, drink: type, seen: true };
  }
  // Swap the drink at every place whose player has switched between tea and Turkish coffee: the old one is taken
  // away toward the player and the new one is set down in its place, full.
  syncDrinks() {
    for (const [id, station] of this.stations) {
      const kind = this.drinkOf(id);
      if (station.drink.kind === kind) continue;
      station.swapped?.();
      const old = station.drink, fresh = drinkSet(this, kind), size = fresh.group.scale.x;
      this.sipsLeft.set(id, { kind, left: SIPS[kind] });
      old.busy?.(); old.busy = null;
      fresh.group.position.copy(TEA_AT); station.group.add(fresh.group); station.drink = fresh;
      const done = () => {
        if (station.swapped !== done) return;
        station.swapped = null; this.clearGroup(old.group); old.group.removeFromParent();
        fresh.group.position.copy(TEA_AT); fresh.group.rotation.y = 0; fresh.group.scale.setScalar(size);
      };
      station.swapped = done;
      if (this.options.reducedMotion || !this.ready) { done(); continue; }
      fresh.group.scale.setScalar(.001);
      this.schedule(0, 1200, {
        tick: progress => {
          if (station.swapped !== done) return;
          const away = smooth(clamp(progress / .5, 0, 1)), down = smooth(clamp((progress - .38) / .62, 0, 1));
          old.group.position.set(TEA_AT.x - away * .6, Math.sin(away * PI) * 1.2, TEA_AT.z - away * 2.2); old.group.scale.setScalar(Math.max(.001, size * (1 - away)));
          fresh.group.position.set(TEA_AT.x, (1 - down) * 1.8, TEA_AT.z - (1 - down) * 1.2); fresh.group.rotation.y = (1 - down) * .8; fresh.group.scale.setScalar(Math.max(.001, size * down));
        },
        finish: done,
      }, true);
    }
    this.requestFrame();
  }
  // Show a line of chat (or an emote) above a character, moving their mouth while it is read out.
  say(id, text, duration = 3200, talk = true) {
    const character = this.characters.get(id);
    if (this.failed || this.destroyed) return;
    if (!character) {
      const label = this.labels.get(id);
      if (!label) return;
      label.querySelector('em')?.remove();
      const line = document.createElement('em'); line.textContent = text; label.append(line);
      setTimeout(() => line.remove(), duration);
      return;
    }
    if (character.bubble) { character.bubble.removeFromParent(); character.bubble.material.map.dispose(); character.bubble.material.dispose(); }
    const map = toTexture(bubbleCanvas(text));
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false }));
    bubble.position.set(0, character.top + 1.1, .5); bubble.renderOrder = 20; bubble.userData.ownMaterial = bubble.userData.ownMap = true;
    character.group.add(bubble); character.bubble = bubble;
    this.schedule(0, duration, {
      tick: (progress, elapsed) => {
        const pop = Math.min(1, elapsed / 160), fade = progress > .92 ? (1 - progress) / .08 : 1;
        bubble.scale.set(4 * pop, 2 * pop, 1); bubble.material.opacity = fade;
        if (talk && character.bubble === bubble && progress < .9) this.mouthShape(character, 'open', 1, .3 + Math.abs(Math.sin(elapsed / 75)) * .85);
      },
      finish: () => { bubble.removeFromParent(); map.dispose(); bubble.material.dispose(); if (character.bubble === bubble) { character.bubble = null; this.applyMood(character, character.mood); } },
    }, true);
  }
  blink() {
    if (this.destroyed || this.failed || !this.ready || document.hidden || this.options.reducedMotion) return;
    const list = [...this.characters.values()].filter(character => character.head.visible);
    if (!list.length) return;
    const character = list[Math.floor(Math.random() * list.length)];
    this.schedule(0, 170, { tick: progress => character.eyes.forEach(eye => { eye.scale.y = eye.userData.open * (1 - Math.sin(progress * PI) * .92); }), finish: () => character.eyes.forEach(eye => { eye.scale.y = eye.userData.open; }) }, true);
  }
  // A player's mood after an event. Small sums leave faces alone.
  moodFor(event) {
    const kind = event.reason?.kind, player = id => id && id !== 'pot';
    if (event.type === 'pay' && event.amount) {
      if (player(event.from) && ['rent', 'tax', 'bail', 'interest', 'card'].includes(kind) && event.amount >= 20) this.express(event.from, event.amount >= 200 ? 'angry' : 'sad');
      if (player(event.to) && ['rent', 'salary', 'card', 'pot'].includes(kind)) this.express(event.to, event.amount >= 200 && kind !== 'salary' ? 'laugh' : 'happy');
    }
  }

  viewFrom(state) {
    const players = state?.kind === 'lobby' ? [] : state?.players || [];
    const pick = read => Object.fromEntries(players.map(p => [p.id, read(p)]));
    const properties = state?.properties || {};
    return {
      positions: pick(p => p.position), jail: pick(p => p.inJail), cash: pick(p => p.cash), bankrupt: pick(p => p.bankrupt), cards: pick(p => p.jailCards?.length || 0),
      owners: Object.fromEntries(Object.entries(properties).map(([i, a]) => [i, a.owner])),
      houses: Object.fromEntries(Object.entries(properties).map(([i, a]) => [i, a.houses])),
      mortgaged: Object.fromEntries(Object.entries(properties).map(([i, a]) => [i, a.mortgaged])),
      pot: state?.freeParkingPot || 0,
      decks: { chance: state?.decks?.chance?.length ?? 16, community: state?.decks?.community?.length ?? 16 },
      turn: state && state.phase !== 'finished' && state.kind !== 'lobby' ? state.players?.[state.turn]?.id : null,
      order: players.map(p => p.id),
    };
  }

  // Where a piece stands on its space. Pieces sharing a space stand apart: a space is 1 wide and 1.6 deep and a
  // piece about .5 across, so two stand one behind the other along the depth, three or four in two columns, five
  // or six in three rows. In the Detour corner the pieces held in the cell stand in it; visitors stand on the
  // Just Visiting strip around it, the first in its outer corner.
  tokenSpot(id) {
    const view = this.view, position = view.positions[id], jailed = position === 10 && view.jail[id];
    const peers = view.order.filter(other => !view.bankrupt[other] && view.positions[other] === position && (position !== 10 || Boolean(view.jail[other]) === Boolean(jailed)));
    const count = peers.length, order = Math.max(0, peers.indexOf(id));
    if (position === 10) {
      // One held in the cell stands in its inner corner, out of the way of visitors and of pieces passing through.
      if (jailed && count === 1) return new THREE.Vector3(-4.8, TOP, 4.8);
      if (jailed) return new THREE.Vector3(-HALF + CORNER - .5 + ((order % 2) - .5) * (count > 1 ? .5 : 0), TOP, HALF - CORNER + .5 + (Math.floor(order / 2) - (Math.ceil(count / 2) - 1) / 2) * .5);
      const [x, z] = (VISITING[count] || VISITING[6])[order % 6];
      return new THREE.Vector3(x, TOP, z);
    }
    const corner = position % 10 === 0, [ox, oz] = shareSpot(count, order, corner);
    return this.local(position, ox, oz);
  }
  // A point on a space in its own frame: x along the side of the board, z out toward the board's edge.
  local(position, ox, oz) {
    const at = pointAt(position), yaw = tileYaw(position);
    at.x += ox * Math.cos(yaw) + oz * Math.sin(yaw); at.z += -ox * Math.sin(yaw) + oz * Math.cos(yaw);
    return at;
  }
  // The route of a move: from where the piece stands, across each space on the way, to its spot at the end.
  // Each space offers a few crossing points, its usual line first; passing the Detour corner they all lie on the
  // Just Visiting strip, well clear of the cell. Where pieces stand in the way, every crossing point is chosen so
  // that both legs to and from it keep clear of them (going round by the inner or outer edge of a full space),
  // and between routes that are clear enough, the one nearest the usual line wins.
  route(path, mover, start, end) {
    const view = this.view, last = path.at(-1);
    const standing = [...this.tokens].filter(([id, entry]) => id !== mover && !entry.moving && !view.bankrupt[id] && view.positions[id] !== last).map(([, entry]) => entry.mesh.position);
    const choices = path.slice(0, -1).map(index => this.crossings(index));
    const picked = choices.map(() => 0), point = i => i < 0 ? start : i >= choices.length ? end : choices[i][picked[i]];
    if (!standing.length) return [start, ...choices.map(list => list[0]), end];
    const room = (a, b) => Math.min(CLEAR, ...standing.map(p => segmentGap(p, a, b)));
    const choose = (i, value) => { let best = 0, score = -Infinity; choices[i].forEach((candidate, k) => { const v = value(candidate) - k * .02; if (v > score + 1e-6) { score = v; best = k; } }); picked[i] = best; };
    // First each crossing on its own, clear of the pieces on and beside its space; then each again with both of
    // its legs (the closer leg counting most), a few times over, so that the route as a whole keeps clear.
    choices.forEach((list, i) => choose(i, candidate => room(candidate, candidate)));
    for (let pass = 0; pass < 4; pass++) choices.forEach((list, i) => choose(i, candidate => { const a = room(point(i - 1), candidate), b = room(candidate, point(i + 1)); return Math.min(a, b) + (a + b) * .1; }));
    return [start, ...choices.map((list, i) => list[picked[i]]), end];
  }
  crossings(index) {
    index = ((index % 40) + 40) % 40;
    if (index === 10) return VISITING_PATH.map(([x, z]) => new THREE.Vector3(x, TOP, z));
    return (index % 10 === 0 ? PASS_CORNER : PASS_SIDE).map(([ox, oz]) => this.local(index, ox, oz));
  }
  // Snaps every piece to its spot (when the game is drawn afresh).
  placeTokens(except = null) {
    for (const [id, entry] of this.tokens) if (id !== except && !entry.moving) { entry.settling = (entry.settling || 0) + 1; entry.mesh.position.copy(this.tokenSpot(id)); entry.mesh.rotation.y = tileYaw(this.view.positions[id]) + PI; }
  }
  // Slides pieces that are out of place to their spots with a little hop: the ones already on a space scoot over
  // when another arrives, and close up again when one leaves. only limits it to the pieces on one space, skip
  // leaves one space's pieces where they are.
  settleTokens(except = null, only = null, skip = null) {
    for (const [id, entry] of this.tokens) {
      const at = this.view.positions[id];
      if (id === except || entry.moving || (only !== null && at !== only) || (skip !== null && at === skip)) continue;
      const to = this.tokenSpot(id), from = entry.mesh.position.clone();
      if (from.distanceToSquared(to) < 1e-4) continue;
      if (this.options.reducedMotion || this.skipping) { entry.mesh.position.copy(to); continue; }
      const run = entry.settling = (entry.settling || 0) + 1;
      this.schedule(0, 380, {
        tick: progress => { if (entry.settling !== run || entry.moving) return; entry.mesh.position.lerpVectors(from, to, smooth(progress)); entry.mesh.position.y = TOP + Math.sin(progress * PI) * .12; },
        finish: () => { if (entry.settling === run && !entry.moving) entry.mesh.position.copy(to); },
      });
    }
  }

  // A name tag floats over every piece; the player to move gets the bright one.
  syncLabels(players) {
    const live = new Set();
    for (const player of players) {
      if (!this.tokens.has(player.id)) continue;
      live.add(player.id);
      let label = this.labels.get(player.id);
      if (!label) { label = document.createElement('div'); label.className = 'token-label'; label.style.display = 'none'; label.append(document.createElement('i'), document.createElement('span')); this.labelLayer.append(label); this.labels.set(player.id, label); }
      label.style.setProperty('--c', player.color); label.lastChild.textContent = player.name;
      label.classList.toggle('turn', this.view.turn === player.id);
    }
    for (const [id, label] of this.labels) if (!live.has(id)) { label.remove(); this.labels.delete(id); }
  }
  placeLabels(width, height, own) {
    const show = this.state && this.state.kind !== 'lobby', placed = [];
    for (const [id, label] of this.labels) {
      const mesh = this.tokens.get(id)?.mesh;
      if (mesh && show && id !== own) { labelAt.copy(mesh.position); labelAt.y += .98; labelAt.project(this.camera); }
      if (!mesh || !show || id === own || labelAt.z > 1 || Math.abs(labelAt.x) > 1.05 || Math.abs(labelAt.y) > 1.05) { label.style.display = 'none'; continue; }
      // Pieces that share a space get their tags stacked rather than piled on each other.
      const x = (labelAt.x + 1) / 2 * width; let y = (1 - labelAt.y) / 2 * height;
      for (let pass = 0; pass < 6 && placed.some(other => Math.abs(other.x - x) < 78 && Math.abs(other.y - y) < 21); pass++) y -= 22;
      placed.push({ x, y });
      label.style.display = ''; label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }
  // Where the camera rests between moves.
  home() { return new THREE.Vector3(0, 0, this.mode === 'table' ? 1.2 : .3); }
  lively() { return Boolean(this.options.lively && !this.options.reducedMotion && !document.hidden); }

  // Bring every object in line with this.view; cheap when nothing changed.
  syncAll() {
    const state = this.state, view = this.view, isGame = state && state.kind !== 'lobby';
    const players = isGame ? state.players : [];
    const live = new Set();
    for (const player of players) {
      if (view.bankrupt[player.id]) continue;
      live.add(player.id);
      const look = [player.token, player.color, player.finish, player.trim, player.base], style = look.join(':');
      let entry = this.tokens.get(player.id);
      if (!entry || entry.style !== style) {
        entry?.mesh.removeFromParent();
        entry = { mesh: this.tokenModel(...look), look, style, moving: false };
        entry.mesh.scale.setScalar(1.18);
        this.tokens.set(player.id, entry); this.pieces.add(entry.mesh);
      }
    }
    for (const [id, entry] of this.tokens) if (!live.has(id)) { entry.mesh.removeFromParent(); this.tokens.delete(id); }
    this.placeTokens();
    this.syncLabels(players);
    for (const square of BOARD) {
      // A space no longer in the game (e.g. after leaving to the lobby) still gets its stamp and buildings cleared.
      if (!(square.index in view.owners) && !this.tiles[square.index].stampKey && !this.tiles[square.index].houses) continue;
      const houses = view.houses[square.index] || 0;
      if (this.tiles[square.index].houses !== houses) this.rebuildBuildings(square.index, houses);
      const owner = players.find(p => p.id === view.owners[square.index]);
      const stampKey = owner ? [owner.id, owner.name, owner.color, view.mortgaged[square.index] ? 'm' : '', this.options.lang].join('|') : '';
      if (this.tiles[square.index].stampKey !== stampKey) { this.tiles[square.index].stampKey = stampKey; this.ownerStamp(square.index, owner, view.mortgaged[square.index]); }
    }
    const viewer = Math.max(0, players.findIndex(p => p.id === this.options.viewer));
    const seated = new Set(), seats = this.seats();
    if (seats) players.forEach((player, index) => {
      seated.add(player.id);
      const station = this.ensureStation(player, index, players.length, viewer), cash = view.cash[player.id] ?? player.cash;
      this.setPlate(station, { ...player, bankrupt: view.bankrupt[player.id] ?? player.bankrupt }, cash);
      this.setMoney(station, cash);
      this.setDeeds(station, player.id);
      this.setCharacter(station, { ...player, bankrupt: view.bankrupt[player.id] ?? player.bankrupt });
      station.glow.material.opacity = view.turn === player.id ? .32 : 0;
    });
    const waiting = seats && !isGame && Array.isArray(state?.players) ? state.players : [];
    waiting.forEach((player, index) => {
      seated.add(player.id);
      const station = this.ensureStation(player, index + 1, waiting.length + 1, 0);
      this.setPlate(station, player, null); this.setCharacter(station, player); station.glow.material.opacity = 0;
    });
    for (const [id, station] of this.stations) if (!seated.has(id)) { this.clearGroup(station.group); station.group.removeFromParent(); this.stations.delete(id); clearTimeout(this.characters.get(id)?.timer); this.characters.delete(id); }
    const houses = Object.values(view.houses).reduce((sum, n) => sum + (n < 5 ? n : 0), 0), hotels = Object.values(view.houses).filter(n => n === 5).length;
    this.setSupply(isGame ? 32 - houses : 32, isGame ? 12 - hotels : 12);
    this.setDeck('chance', view.decks.chance); this.setDeck('community', view.decks.community);
    this.setPot(view.pot);
    for (const die of this.dice) die.visible = Boolean(isGame);
    if (Number.isInteger(this.options.selected)) this.placeFrame(this.selection, this.options.selected); else this.selection.visible = false;
    this.requestFrame();
  }

  update(state, options = {}) {
    if (this.destroyed || this.failed) return;
    if (!this.ready) { this.pending = [state, { ...this.pending?.[1], ...options }]; return; }
    const previous = this.state, before = this.options;
    this.options = { ...this.options, ...options };
    if (this.options.drinks !== before.drinks) this.syncDrinks();
    if (before.palette !== this.options.palette || before.theme !== this.options.theme || before.scenery !== this.options.scenery || before.view !== this.options.view) {
      if (before.theme !== this.options.theme && this.set && !this.options.reducedMotion) this.dusk(this.options.theme === 'dark');
      else { clearTimeout(this.duskTimer); cancelAnimationFrame(this.duskFrame); this.veil?.classList.remove('on'); this.finishAnimations(); this.buildScenery(); }
    }
    if (before.relief !== this.options.relief) this.applyRelief();
    else if (before.city !== this.options.city && this.city && this.city.detail !== this.options.city) this.rebuildCity();
    // Before a game the camera drifts slowly around the table; it comes back to the front when play starts.
    const attract = Boolean(this.options.attract);
    if (attract !== this.attract) {
      this.attract = attract;
      this.cameraState.azimuth = Math.atan2(Math.sin(this.cameraState.azimuth), Math.cos(this.cameraState.azimuth));
      this.targetCamera.azimuth = attract ? this.cameraState.azimuth : 0; this.targetCamera.elevation = attract ? ELEVATION.attract : ELEVATION[this.mode === 'table' ? 'table' : 'board'];
    }
    const isGame = state && state.kind !== 'lobby';
    const incomingId = state?.lastAction?.id ?? state?.revision ?? null;
    const isNew = incomingId !== this.actionId;
    const animate = Boolean(this.options.animate && !this.options.reducedMotion && isNew && previous && isGame && previous.kind !== 'lobby' && state.events?.length);
    if (!isNew && this.animations.length) {
      // Re-renders (selection, language) keep the running replay; only the selection frame moves.
      this.state = state;
      if (Number.isInteger(this.options.selected)) this.placeFrame(this.selection, this.options.selected); else this.selection.visible = false;
      this.requestFrame(); return;
    }
    this.finishAnimations();
    this.state = state; this.actionId = incomingId;
    if (!animate) { this.view = this.viewFrom(state); this.syncAll(); return; }
    this.view ??= this.viewFrom(previous);
    this.syncAll();
    const { steps, total } = eventTimeline(state.events, false, this.options.speed || 1);
    for (const step of steps) {
      const handler = this.handler(step.event, step.duration);
      if (handler) this.schedule(step.at, step.duration, handler);
    }
    this.schedule(total, 0, { finish: () => { this.view = this.viewFrom(this.state); this.syncAll(); this.focusTarget.copy(this.home()); this.focusZoomTarget = 1; } });
  }

  handler(event, duration) {
    const view = this.view;
    switch (event.type) {
      case 'roll': {
        const throwAt = .44, mid = new THREE.Vector3(), other = new THREE.Vector3(), held = new THREE.Vector3(), sideways = new THREE.Vector3(1, 0, 0), spin = new THREE.Quaternion(), axis = new THREE.Vector3(.6, 1, .3).normalize();
        let place, starts = [], cup, release;
        return {
          begin: () => {
            const station = this.stations.get(event.playerId);
            station?.group.updateWorldMatrix(true, false);
            const at = (x, y, z) => station ? station.group.localToWorld(new THREE.Vector3(x, y, z)) : new THREE.Vector3(x, y, z + 9.5);
            if (station) sideways.set(1, 0, 0).applyQuaternion(station.group.quaternion);
            cup = at(0, 3, -.9); release = at(-.15, 1.8, -.35);
            starts = this.dice.map(die => die.position.clone());
            place = this.throwDice(event.dice, release, duration * (1 - throwAt));
            if (!this.skipping && duration) this.callbacks.onDice?.(place.knocks, throwAt * duration);
            const shake = span => (pos, progress, elapsed) => { const k = (progress * span - .18) / .2; if (k > 0 && k < 1) { const s = Math.sin(k * PI); pos.y += Math.sin(elapsed / 38) * .17 * s; pos.x += Math.sin(elapsed / 57) * .07 * s; } };
            this.gesture(event.playerId, 1, 0, duration * .72, [[.18 / .72, at(-.6, 3, -.9)], [.38 / .72, at(-.6, 3, -.9)], [throwAt / .72, release], [.56 / .72, at(-.15, 1.2, .35)]], { wiggle: shake(.72) });
            this.gesture(event.playerId, -1, 0, duration * .6, [[.18 / .6, at(.6, 2.97, -.9)], [.38 / .6, at(.6, 2.97, -.9)]], { wiggle: shake(.6) });
          },
          tick: (progress, elapsed) => {
            if (progress >= throwAt) { place?.(elapsed - throwAt * duration); return; }
            // Until the throw the dice rattle between the hands (or in the throwing hand once it swings).
            const right = this.handWorld(event.playerId, 1, mid), left = this.handWorld(event.playerId, -1, other);
            if (!right) mid.copy(progress < .38 ? cup : release); else if (left && progress < .38) mid.add(other).multiplyScalar(.5);
            this.dice.forEach((die, i) => {
              held.copy(mid).addScaledVector(sideways, i ? .24 : -.24); held.y += .05;
              const gather = clamp(progress / .16, 0, 1);
              if (gather < 1) { die.position.lerpVectors(starts[i], held, smooth(gather)); die.position.y += Math.sin(gather * PI) * 1.2; }
              else die.position.copy(held);
              die.quaternion.premultiply(spin.setFromAxisAngle(axis, i ? .21 : -.27));
            });
          },
          finish: () => { place?.(duration); if (event.doubles && !event.inJail) this.express(event.playerId, event.streak >= 3 ? 'surprised' : 'happy', 1600); },
        };
      }
      case 'move': {
        const entry = () => this.tokens.get(event.playerId);
        let points = [], arrived = false, left = false;
        return {
          begin: () => {
            const token = entry(); if (!token) return;
            token.moving = true;
            const start = token.mesh.position.clone();
            view.positions[event.playerId] = event.path.at(-1);
            if (event.jump) { view.jail[event.playerId] = true; points = [start, this.tokenSpot(event.playerId)]; view.jail[event.playerId] = false; }
            else if (event.fly) points = [start, this.tokenSpot(event.playerId)];
            else points = this.route(event.path, event.playerId, start, this.tokenSpot(event.playerId));
            // Those it leaves behind close up once it is off their space, and those where it is going scoot over as
            // it arrives (both in tick).
            arrived = false; left = false;
          },
          tick: progress => {
            const token = entry(); if (!token || points.length < 2) return;
            const mesh = token.mesh;
            const last = event.jump || event.fly ? .62 : (points.length - 2) / (points.length - 1) + .25 / (points.length - 1);
            if (!left && progress >= (event.jump || event.fly ? .3 : .7 / (points.length - 1))) { left = true; this.settleTokens(event.playerId, null, event.path.at(-1)); }
            if (!arrived && progress >= last) { arrived = true; this.settleTokens(event.playerId, event.path.at(-1)); }
            if (event.jump) {
              mesh.position.lerpVectors(points[0], points[1], smooth(progress)); mesh.position.y = TOP + Math.sin(progress * PI) * 2.4;
              mesh.rotation.y += .25;
            } else if (event.fly) {
              // Card travel: lift off, glide on an eased arc (slow, fast, slow), settle on the destination.
              const [a, b] = points, distance = Math.hypot(b.x - a.x, b.z - a.z), glide = easeInOut(clamp((progress - .14) / .72, 0, 1));
              const lift = progress < .14 ? ease(progress / .14) : progress > .86 ? 1 - ease((progress - .86) / .14) : 1;
              mesh.position.lerpVectors(a, b, glide);
              mesh.position.y = TOP + lift * .9 + Math.sin(glide * PI) * Math.min(3.2, .5 + distance * .14);
              if (distance > .01) mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
              mesh.rotation.x = Math.sin(glide * PI * 2) * .28;
            } else {
              const moved = progress * (points.length - 1), step = Math.min(points.length - 2, Math.floor(moved)), local = moved - step;
              mesh.position.lerpVectors(points[step], points[step + 1], smooth(local)); mesh.position.y = TOP + Math.sin(local * PI) * .32;
              const dx = points[step + 1].x - points[step].x, dz = points[step + 1].z - points[step].z;
              if (Math.hypot(dx, dz) > .01) mesh.rotation.y = Math.atan2(dx, dz);
              mesh.rotation.z = Math.sin(local * PI * 2) * .06;
            }
            // The camera leans toward the moving piece: a long way in the table view, a touch in the board view.
            const table = this.mode === 'table', follow = table ? .7 : .28;
            this.focusTarget.set(mesh.position.x * follow, 0, mesh.position.z * follow + (table ? 0 : .3)); this.focusZoomTarget = table ? 1.45 : 1.12;
          },
          finish: () => { const token = entry(); if (!left) { left = true; this.settleTokens(event.playerId, null, event.path.at(-1)); } if (!arrived) { arrived = true; this.settleTokens(event.playerId, event.path.at(-1)); } if (!token) return; token.moving = false; token.mesh.rotation.z = 0; token.mesh.rotation.x = 0; if (points.length) token.mesh.position.copy(points.at(-1)); },
        };
      }
      case 'land': case 'own': case 'rentFree': case 'unsold': case 'declined': case 'auction': case 'reveal':
        return { begin: () => this.pulse(event.space ?? event.property, event.type === 'rentFree' ? '#9fd6a0' : '#ffd27a', Math.max(700, duration)) };
      case 'jail': case 'jailStay':
        return { begin: () => { if (event.type === 'jail') { view.jail[event.playerId] = true; view.positions[event.playerId] = 10; this.settleTokens(); } this.pulse(10, '#ff6a5a', 900); this.express(event.playerId, 'sad', 2400); } };
      case 'release':
        return { begin: () => { view.jail[event.playerId] = false; this.settleTokens(); this.express(event.playerId, 'happy'); } };
      case 'card': return this.cardHandler(event, duration);
      case 'pay': return this.payHandler(event, duration);
      case 'buy': return this.deedFlight(event.playerId, event.property, duration);
      case 'bid': case 'sealed': return { begin: () => this.express(event.playerId, 'think', 1200) };
      case 'debt': return { begin: () => this.express(event.playerId, 'surprised', 1800) };
      case 'build': case 'sell':
        return { begin: () => { view.houses[event.property] = event.houses; this.rebuildBuildings(event.property, event.houses, event.type === 'build'); this.pulse(event.property, '#ffd27a', 700); if (event.type === 'build') this.express(event.playerId, 'happy'); } };
      case 'mortgage': case 'unmortgage':
        return { begin: () => { view.mortgaged[event.property] = event.type === 'mortgage'; this.syncAll(); this.pulse(event.property, event.type === 'mortgage' ? '#c9c2b4' : '#ffd27a', 700); } };
      case 'trade':
        return { begin: () => { for (const index of event.giveProperties) view.owners[index] = event.toId; for (const index of event.receiveProperties) view.owners[index] = event.fromId; this.syncAll(); this.express(event.fromId, 'happy'); this.express(event.toId, 'happy'); } };
      case 'reject': return { begin: () => this.express(event.playerId, 'think', 1400) };
      case 'bankrupt': {
        const token = this.tokens.get(event.playerId);
        return { begin: () => this.express(event.playerId, 'sad', 3000), tick: progress => { if (token) { token.mesh.rotation.z = ease(progress) * PI / 2; token.mesh.position.y = TOP + Math.sin(progress * PI) * .2; } }, finish: () => { view.bankrupt[event.playerId] = true; } };
      }
      case 'turn': return { begin: () => { view.turn = event.playerId; for (const [id, station] of this.stations) station.glow.material.opacity = id === event.playerId ? .32 : 0; } };
      case 'win': return { begin: () => { this.confetti(); for (const id of this.characters.keys()) this.express(id, id === event.playerId ? 'laugh' : 'surprised', 4000); } };
      default: return null;
    }
  }

  // Drawing a card: the game's pop-up shows the card and its draw (app.js). The scene tells it when, through
  // onCard, on the frame the draw starts here: the page's own timers run on even when frames are slow, and the
  // card must never open before the piece has landed. On the table the top card leaves its deck for as long as
  // it is out, then goes back under the deck (a Detour pass goes to its holder's place).
  cardHandler(event, duration) {
    const keep = event.card.endsWith('-pass');
    return {
      begin: () => {
        this.setDeck(event.deck, Math.max(0, this.decks[event.deck].count - 1));
        if (!this.skipping) this.callbacks.onCard?.(event, duration);
      },
      tick: progress => { if (progress > .2 && !this.cardSeen) { this.cardSeen = true; this.express(event.playerId, 'surprised', 1500); } },
      finish: () => {
        this.cardSeen = false;
        if (!keep) this.setDeck(event.deck, this.decks[event.deck].count + 1);
        else this.view.cards[event.playerId] = (this.view.cards[event.playerId] || 0) + 1;
        this.syncAll();
      },
    };
  }

  // Payments move real notes: they leave the payer's stacks (changing a large note if needed) and land on
  // the payee's, so every wallet on the table always adds up to its owner's cash. The payer scoops the notes
  // up and tosses them; the payee reaches out and gathers them in.
  payHandler(event, duration) {
    const isPlayer = who => who && who !== 'pot';
    let notes = [], take = {}, span = 1;
    return {
      begin: () => {
        const wallet = isPlayer(event.from) ? this.stations.get(event.from)?.wallet : null;
        take = (wallet && this.pickNotes(wallet, event.amount)) || this.notesFor(event.amount).reduce((counts, value) => ({ ...counts, [value]: (counts[value] || 0) + 1 }), {});
        if (isPlayer(event.from)) this.view.cash[event.from] -= event.amount;
        if (event.from === 'pot') this.view.pot -= event.amount;
        this.syncAll();
        const list = DENOMS.flatMap(value => Array(take[value] || 0).fill(value)), lead = .24;
        span = 1 - lead - Math.min(.26, .045 * Math.max(0, list.length - 1));
        notes = list.map((value, i) => {
          const note = this.note(value), from = this.noteSpot(event.from, value), to = this.noteSpot(event.to, value);
          note.position.copy(from); note.rotation.y = spread(PI); note.userData = { from, to, delay: lead + Math.min(.26, i * .045), appear: !this.solid(event.from), vanish: !this.solid(event.to) }; this.effects.add(note);
          return note;
        });
        if (isPlayer(event.from) && list.length) {
          const grab = this.noteSpot(event.from, list[0]).add(new THREE.Vector3(0, .14, 0)), toss = grab.clone().lerp(this.noteSpot(event.to, list[0]), .2);
          toss.y = grab.y + 1.2;
          this.gesture(event.from, 1, 0, duration * .62, [[.3, grab], [.42, grab], [.7, toss]]);
        }
        if (isPlayer(event.to) && list.length) {
          const land = this.noteSpot(event.to, list.at(-1));
          this.gesture(event.to, -1, duration * .45, duration * .55, [[.4, land.clone().add(new THREE.Vector3(0, .7, 0))], [.8, land.clone().add(new THREE.Vector3(0, .14, 0))]]);
        }
        this.moodFor(event);
      },
      tick: progress => {
        notes.forEach(note => {
          const { from, to, delay } = note.userData, t = smooth(clamp((progress - delay) / span, 0, 1));
          note.position.lerpVectors(from, to, t); note.position.y += Math.sin(t * PI) * 1.8;
          note.rotation.x = Math.sin(t * PI) * .5; note.rotation.y += .03;
          note.scale.setScalar((note.userData.appear ? smooth(clamp(t * 5, 0, 1)) : 1) * (note.userData.vanish ? 1 - smooth(clamp((t - .78) / .22, 0, 1)) : 1) || .001);
        });
      },
      finish: () => {
        notes.forEach(note => note.removeFromParent());
        if (isPlayer(event.to)) {
          this.view.cash[event.to] = (this.view.cash[event.to] || 0) + event.amount;
          const wallet = this.stations.get(event.to)?.wallet;
          if (wallet) for (const value in take) wallet[value] += take[value];
        }
        if (event.to === 'pot') this.view.pot += event.amount;
        this.syncAll();
      },
    };
  }

  // A bought deed flies from the bank into its own slot; the row slides apart for it while it is in the air,
  // and the buyer reaches out to take it.
  deedFlight(playerId, index, duration) {
    let card, from, to, vanish = false;
    const target = new THREE.Quaternion(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    return {
      begin: () => {
        from = this.bankGroup.visible ? BANK.clone().add(new THREE.Vector3(0, .3, 0)) : pointAt(index).setY(TOP + .3);
        this.view.owners[index] = playerId;
        const station = this.stations.get(playerId);
        if (station) this.setDeeds(station, playerId, { hold: index });
        const placed = station?.cards.get('d' + index);
        card = this.sheet(this.effects, DEED.w, DEED.h, this.texture(`deed:${index}:`, () => deedCanvas(BOARD[index], false)), [0, 0, 0]);
        card.castShadow = true;
        if (placed) { placed.updateWorldMatrix(true, false); to = placed.getWorldPosition(new THREE.Vector3()); placed.getWorldQuaternion(target); }
        else { to = station ? this.stationAnchor(playerId, new THREE.Vector3(0, .05, .95)) : this.noteSpot(playerId); target.copy(card.quaternion); vanish = !station; }
        this.gesture(playerId, -1, duration * .3, duration * .7, [[.55, to.clone().add(new THREE.Vector3(0, .8, 0))], [.85, to.clone().add(new THREE.Vector3(0, .12, 0))]]);
        this.pulse(index, '#ffd27a', 900);
        this.express(playerId, 'happy');
      },
      tick: progress => {
        const t = smooth(progress);
        card.position.lerpVectors(from, to, t); card.position.y += Math.sin(t * PI) * 2.2;
        card.quaternion.copy(target).premultiply(spin.setFromAxisAngle(up, (1 - t) * PI * 2));
        card.scale.setScalar((1 + Math.sin(t * PI) * .5) * (vanish ? 1 - smooth(clamp((t - .8) / .2, 0, 1)) : 1) || .001);
      },
      finish: () => {
        card?.removeFromParent();
        const placed = this.stations.get(playerId)?.cards.get('d' + index);
        if (placed) placed.visible = true;
        this.syncAll();
      },
    };
  }

  confetti() {
    const pieces = [], colors = ['#d9a441', '#2e7a48', '#b3352b', '#f0e7d4', '#2f659f'];
    for (let i = 0; i < 90; i++) {
      const piece = this.mesh(this.effects, this.geometry('confetti', () => new THREE.PlaneGeometry(.1, .2)), this.standard(colors[i % colors.length], { side: THREE.DoubleSide, roughness: .5 }), [0, 0, 0], false);
      pieces.push({ piece, x: spread(9), z: spread(9), speed: 1.4 + Math.random(), phase: Math.random() * PI * 2 });
    }
    this.schedule(0, 3200, {
      tick: progress => pieces.forEach(({ piece, x, z, speed, phase }) => { piece.position.set(x + Math.sin(progress * 6 + phase) * .5, 9 - progress * 9 * speed / 2, z + Math.cos(progress * 7 + phase) * .5); piece.rotation.set(progress * 11 + phase, progress * 9, phase); piece.visible = piece.position.y > TOP; }),
      finish: () => pieces.forEach(({ piece }) => piece.removeFromParent()),
    });
  }

  // Replay steps go in animations (and are fast-forwarded when a newer state arrives); ambient ones are
  // the table's own life (blinks, faces, speech, sliding cards) and simply play out.
  schedule(delay, duration, { begin, tick, finish } = {}, ambient = false) {
    const animation = { start: performance.now() + delay, duration, begin, tick, finish, begun: false };
    (ambient ? this.ambient : this.animations).push(animation);
    this.requestFrame();
    return animation;
  }
  finishAnimations() {
    // Jump every pending step to its end, in order, so the table matches the latest state. Nothing skipped
    // over is announced (a card that was never shown is not opened now).
    this.skipping = true;
    try {
      for (let guard = 0; guard < 8 && this.animations.length; guard++) {
        const list = this.animations.sort((a, b) => a.start - b.start); this.animations = [];
        for (const animation of list) {
          if (!animation.begun) { animation.begun = true; animation.begin?.(); }
          animation.tick?.(1, animation.duration); animation.finish?.();
        }
      }
    } finally { this.skipping = false; }
  }

  bindControls() {
    const canvas = this.renderer.domElement;
    const listen = (target, name, handler, options) => { target.addEventListener(name, handler, options); this.listeners.push(() => target.removeEventListener(name, handler, options)); };
    // Two fingers pinch to zoom.
    const touches = new Map(), spread2 = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    let pinch = 0;
    listen(canvas, 'pointerdown', event => {
      if (event.pointerType === 'touch') { touches.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (touches.size === 2) { pinch = spread2(); if (this.pointer) this.pointer.dragged = true; } }
      if (event.button !== 0 || this.pointer) return;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, initialX: event.clientX, initialY: event.clientY, dragged: false };
      if (!this.locked) { canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing'; }
    });
    listen(canvas, 'pointermove', event => {
      // Mouse look: with the pointer locked, moving the mouse turns your head like a first-person game.
      if (this.locked) { this.turnHead(-event.movementX * .0025, -event.movementY * .0025); return; }
      if (touches.has(event.pointerId)) { touches.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (touches.size === 2) { const gap = spread2(); this.zoom((gap - pinch) * .03); pinch = gap; return; } }
      if (!this.pointer) { if (event.pointerType === 'mouse') this.hoverAt(event.clientX, event.clientY); return; }
      if (event.pointerId !== this.pointer.id) return;
      const dx = event.clientX - this.pointer.x, dy = event.clientY - this.pointer.y;
      this.pointer.dragged ||= Math.hypot(event.clientX - this.pointer.initialX, event.clientY - this.pointer.initialY) > 5;
      if (this.pointer.dragged) {
        if (this.mode === 'seat') this.turnHead(dx * .005, dy * .004);
        else { this.targetCamera.azimuth -= dx * .008; this.targetCamera.elevation = clamp(this.targetCamera.elevation + dy * .006, this.seats() ? .14 : .42, 1.45); this.requestFrame(); }
      }
      this.pointer.x = event.clientX; this.pointer.y = event.clientY;
    });
    const release = event => {
      touches.delete(event.pointerId);
      if (!this.pointer || this.pointer.id !== event.pointerId) return;
      const select = !this.pointer.dragged && event.type === 'pointerup'; this.pointer = null; canvas.style.cursor = 'grab';
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (!select) return;
      const rect = canvas.getBoundingClientRect();
      if (this.locked) this.selectAt(rect.left + rect.width / 2, rect.top + rect.height / 2); else this.selectAt(event.clientX, event.clientY);
    };
    listen(canvas, 'pointerup', release); listen(canvas, 'pointercancel', release); listen(canvas, 'lostpointercapture', release);
    listen(canvas, 'wheel', event => { event.preventDefault(); this.zoom(clamp(-event.deltaY * .01, -2, 2)); }, { passive: false });
    listen(canvas, 'pointerleave', () => this.hoverAt(null));
    listen(document, 'visibilitychange', () => { if (!document.hidden) { this.last = 0; this.requestFrame(); } });
    listen(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.callbacks.onLook?.(this.locked); });
  }
  turnHead(yaw, pitch) {
    this.targetLook.yaw = clamp(this.targetLook.yaw + yaw, -2.4, 2.4);
    this.targetLook.pitch = clamp(this.targetLook.pitch + pitch, -1.3, .3);
    this.requestFrame();
  }
  // Seat view looks out through your own blob's eyes: its head is hidden, its hands stay in view when they act.
  setMode(mode) {
    mode = mode === 'seat' || mode === 'table' ? mode : 'board';
    const changed = mode !== this.mode;
    this.mode = mode;
    this.targetLook = { ...LOOK }; this.eyeReady = false;
    if (mode !== 'seat') this.lockLook(false);
    if (changed) { this.hoverAt(null); if (mode !== 'seat') { this.targetCamera.elevation = this.attract ? ELEVATION.attract : ELEVATION[mode]; this.targetCamera.zoom = 1; } this.focusTarget.copy(this.home()); }
    if (this.ready && !this.failed) { this.syncAll(); this.requestFrame(); }
  }
  seatOwner() { return this.options.viewer ?? this.view?.turn ?? this.view?.order?.[0] ?? null; }
  lockLook(on = true) {
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    if (on && this.mode === 'seat') canvas.requestPointerLock?.()?.catch?.(() => {});
    else if (!on && document.pointerLockElement === canvas) document.exitPointerLock();
  }

  // The board space under a point of the screen, or null.
  pick(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerVector.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointerVector, this.camera);
    return this.raycaster.intersectObjects(this.tiles.map(tile => tile.hit), false)[0]?.object.userData.space ?? null;
  }
  selectAt(clientX, clientY) {
    const index = this.pick(clientX, clientY);
    if (index !== null) this.callbacks.onSelect(index);
  }
  // A soft frame follows the mouse over the board, so it is clear what a click will open.
  hoverAt(clientX, clientY) {
    if (!this.ready || this.failed) return;
    const index = clientX === null || this.mode === 'seat' ? null : this.pick(clientX, clientY);
    if (index === this.hovered) return;
    this.hovered = index; this.renderer.domElement.style.cursor = index === null ? 'grab' : 'pointer';
    if (index === null) this.hover.visible = false; else { this.placeFrame(this.hover, index); this.hover.material.opacity = .3; }
    this.requestFrame();
  }
  zoom(delta) {
    if (!this.ready || this.failed) return;
    if (this.mode === 'seat') this.targetLook.fov = clamp(this.targetLook.fov * Math.exp(-delta * .1), 26, 72);
    else this.targetCamera.zoom = clamp(this.targetCamera.zoom * Math.exp(delta * .13), .7, 2.6);
    this.requestFrame();
  }
  rotate(delta) { if (this.ready && !this.failed) { if (this.mode === 'seat') this.turnHead(-delta, 0); else { this.targetCamera.azimuth += delta; this.requestFrame(); } } }
  resetCamera() { if (this.ready && !this.failed) { this.cameraState.azimuth = Math.atan2(Math.sin(this.cameraState.azimuth), Math.cos(this.cameraState.azimuth)); this.targetCamera = { azimuth: 0, elevation: ELEVATION[this.mode === 'table' ? 'table' : 'board'], zoom: 1 }; this.targetLook = { ...LOOK }; this.requestFrame(); } }
  resize() {
    if (!this.ready || this.destroyed || this.failed) return;
    const width = this.container.clientWidth, height = this.container.clientHeight;
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height, false); this.camera.aspect = width / height; this.camera.updateProjectionMatrix(); this.requestFrame();
  }
  requestFrame() { if (this.ready && !this.frame && !this.destroyed && !this.failed) this.frame = requestAnimationFrame(time => this.render(time)); }

  render(time) {
    this.frame = 0;
    if (this.destroyed || this.failed) return;
    let moving = false;
    const factor = this.options.reducedMotion ? 1 : .2, lively = this.lively();
    const dt = this.last ? Math.min(.1, Math.max(0, (time - this.last) / 1000)) : 0;
    this.last = time; this.clock += dt;
    // If frames come slowly while something is moving, draw fewer pixels.
    if (dt && this.fast) { this.slow = dt > .034 ? this.slow + 1 : Math.max(0, this.slow - .5); if (this.slow > 45 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - .25); this.slow = 0; this.renderer.setPixelRatio(this.ratio); this.resize(); } }
    if (this.attract && lively && !this.pointer) this.targetCamera.azimuth += dt * .05;
    for (const key of ['azimuth', 'elevation', 'zoom']) {
      const difference = this.targetCamera[key] - this.cameraState[key];
      if (Math.abs(difference) > .0001) { this.cameraState[key] += difference * factor; moving = true; } else this.cameraState[key] = this.targetCamera[key];
    }
    const gap = this.focusZoomTarget - this.focusZoom;
    if (Math.abs(gap) > .002 || this.focus.distanceToSquared(this.focusTarget) > 1e-5) { this.focus.lerp(this.focusTarget, factor * .35); this.focusZoom += gap * factor * .35; moving = true; }
    const seat = this.mode === 'seat' && this.stations.get(this.seatOwner());
    let fov = 36;
    if (seat) {
      for (const key of ['yaw', 'pitch', 'fov']) {
        const difference = this.targetLook[key] - this.look[key];
        if (Math.abs(difference) > .0005) { this.look[key] += difference * (this.locked ? .6 : factor * 1.4); moving = true; } else this.look[key] = this.targetLook[key];
      }
      seat.group.updateWorldMatrix(true, false);
      const eye = seat.group.localToWorld(SEAT_EYE.clone());
      if (!this.eyeReady || this.options.reducedMotion) { this.eye.copy(eye); this.eyeReady = true; }
      else if (this.eye.distanceToSquared(eye) > 1e-4) { this.eye.lerp(eye, .08); moving = true; }
      const yaw = Math.atan2(-this.eye.x, -this.eye.z) + this.look.yaw, pitch = this.look.pitch;
      this.camera.position.copy(this.eye);
      this.camera.lookAt(this.eye.x + Math.sin(yaw) * Math.cos(pitch), this.eye.y + Math.sin(pitch), this.eye.z + Math.cos(yaw) * Math.cos(pitch));
      fov = this.look.fov;
    } else {
      const { azimuth, elevation, zoom } = this.cameraState;
      // The table view stays far enough back to keep the seated characters in frame; the board view fills the screen with the board.
      const aspect = this.camera.aspect, room = this.seats(); let distance = (this.mode === 'table' ? 48 / Math.min(1.2, aspect) : Math.max(21.4, 20.4 / aspect + 4.6) * (this.attract ? 1.1 : 1)) / zoom / this.focusZoom;
      // In the room the camera stays inside the walls, and the haze is far off.
      if (room) distance = Math.min(distance, (ROOM.z - 5) / Math.cos(elevation));
      this.scene.fog.near = distance + (room ? 120 : 18); this.scene.fog.far = distance + (room ? 420 : 60);
      this.camera.position.set(Math.sin(azimuth) * Math.cos(elevation) * distance, Math.sin(elevation) * distance, Math.cos(azimuth) * Math.cos(elevation) * distance).add(this.focus);
      this.camera.lookAt(this.focus);
    }
    if (seat) { this.scene.fog.near = 150; this.scene.fog.far = 450; }
    // Steam rises from the glasses and cups that are still hot and not yet nearly empty.
    // Three wisps each, a third of a cycle apart: each rises from the surface, sways, widens and thins out.
    if (lively) for (const [id, station] of this.stations) {
      const { steam, kind } = station.drink, share = this.drinkLeft(id, kind), offset = station.group.position.x * .13 + station.group.position.z * .07;
      steam.children.forEach((wisp, i) => {
        const t = (this.clock * .2 + offset + i / 3) % 1, sway = Math.sin(this.clock * .6 + i * 2.1 + offset * 7);
        wisp.position.set(sway * .18 * t, -1 + t * 1.6, Math.cos(this.clock * .45 + i) * .08 * t);
        wisp.scale.set(.75 + t * .9, 1.7 + t * 1.1, 1);
        wisp.material.rotation = sway * .22 * t;
        wisp.material.opacity = share > .2 ? Math.sin(t * PI) ** 1.4 * .3 * share : 0;
      });
    }
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    // The picture is shifted so the board clears the panels drawn over it (the start card, the action dock).
    const wanted = this.options.inset || { x: 0, y: 0 }, width = this.container.clientWidth, height = this.container.clientHeight;
    for (const axis of ['x', 'y']) { const gap = (wanted[axis] || 0) - this.inset[axis]; if (Math.abs(gap) > .5) { this.inset[axis] += gap * factor; moving = true; } else this.inset[axis] = wanted[axis] || 0; }
    const insetKey = [width, height, Math.round(this.inset.x), Math.round(this.inset.y), seat ? 1 : 0].join(':');
    if (insetKey !== this.insetKey) { this.insetKey = insetKey; if (seat || (!this.inset.x && !this.inset.y)) this.camera.clearViewOffset(); else this.camera.setViewOffset(width, height, -this.inset.x, this.inset.y, width, height); }
    const own = seat ? this.seatOwner() : null;
    for (const [id, character] of this.characters) { character.head.visible = id !== own; if (character.bubble) character.bubble.visible = id !== own; }
    // Blobs turn toward whatever is happening on the board.
    for (const [id, character] of this.characters) {
      const station = this.stations.get(id);
      if (!station || id === own) continue;
      const head = character.head.getWorldPosition(headAt), dx = this.focusTarget.x - head.x, dz = this.focusTarget.z - head.z;
      head.y += KIT.eyeY;
      let yaw = Math.atan2(dx, dz) - station.group.rotation.y;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      const want = { y: clamp(yaw, -.7, .7), x: clamp(Math.atan2(head.y - this.focusTarget.y, Math.hypot(dx, dz)) * .25, 0, .1) };
      for (const axis of ['x', 'y']) {
        if (axis === 'y' && MOODS[character.mood]?.shake && this.ambient.length) continue;
        const gap = want[axis] - character.head.rotation[axis];
        if (Math.abs(gap) > .002) { character.head.rotation[axis] += gap * (this.options.reducedMotion ? 1 : .12); moving = true; }
      }
    }
    const now = performance.now();
    for (const list of [this.animations, this.ambient]) {
      const finished = [];
      for (const animation of list) {
        if (now < animation.start) continue;
        if (!animation.begun) { animation.begun = true; animation.begin?.(); }
        const elapsed = now - animation.start, progress = animation.duration ? clamp(elapsed / animation.duration, 0, 1) : 1;
        animation.tick?.(progress, elapsed);
        if (progress >= 1) finished.push(animation);
      }
      for (const animation of finished) { list.splice(list.indexOf(animation), 1); animation.finish?.(); }
    }
    for (const character of this.characters.values()) this.poseArms(character);
    this.outside?.update(dt, this.clock, lively);
    // The city's water and ferries move while it is lively; its buildings duck under the dice either way.
    if (this.city && dt && this.city.update(dt, this.clock, { lively, hold: now < this.boatHold, dice: this.dice[0].visible ? this.dice.map(die => die.position) : [] })) moving = true;
    this.camera.updateMatrixWorld(); this.placeLabels(width, height, own);
    try {
      if (this.pipeline) this.pipeline.render(); else this.renderer.render(this.scene, this.camera);
    } catch (error) {
      if (this.pipeline) { console.warn('Post-processing failed; rendering directly.', error); this.pipeline = null; } else return this.fail(error);
    }
    // While something moves, draw every frame; otherwise the water and ferries tick over at a gentler rate.
    this.fast = Boolean(this.animations.length || this.ambient.length || moving);
    clearTimeout(this.idle);
    if (this.fast) this.requestFrame(); else if (lively) this.idle = setTimeout(() => this.requestFrame(), 38);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true; cancelAnimationFrame(this.frame); this.frame = 0;
    this.lockLook(false); clearInterval(this.blinker); clearTimeout(this.idle); clearTimeout(this.duskTimer); cancelAnimationFrame(this.duskFrame); this.veil?.remove(); this.labelLayer?.remove(); this.labels.clear();
    for (const character of this.characters.values()) clearTimeout(character.timer);
    this.observer?.disconnect(); this.listeners.forEach(remove => remove());
    this.animations = []; this.ambient = []; this.characters.clear();
    this.scene?.traverse(object => { if (object.userData.ownGeometry) object.geometry?.dispose(); if (object.userData.ownMaterial) object.material?.dispose(); });
    this.geometries.forEach(geometry => geometry.dispose()); this.materials.forEach(material => material.dispose()); this.textures.forEach(texture => texture.dispose());
    this.envTarget?.dispose();
    try { this.renderer?.dispose(); } catch {}
    this.renderer?.domElement.remove();
    this.tokens.clear(); this.stations.clear();
  }
}
