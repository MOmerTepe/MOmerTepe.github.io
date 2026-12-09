// Istanbul Exchange's 3D table, drawn with Three.js's WebGPU renderer (it falls back to WebGL 2).
// A printed board, title deeds, banknotes, card decks and die-cast pieces sit under a warm lamp,
// and every game event is replayed in order from state.events. Three.js 0.186.1 (MIT) is vendored.
import * as THREE from 'three/webgpu';
import { pass, mrt, normalView, screenUV, builtinAOContext } from 'three/tsl';
import { ao } from './vendor/addons/GTAONode.js';
import { bloom } from './vendor/addons/BloomNode.js';
import { BOARD, GROUPS, cardText } from './board.js?v=20261209-3';
import { eventTimeline } from './graphics.js?v=20261209-3';

const PI = Math.PI, W = 12.2, HALF = W / 2, CORNER = 1.6, TOP = .1, DIE = .42, EDGE = HALF - CORNER / 2;
const CARD = { w: 1.9, h: 1.2, t: .008 }, NOTE = { w: .86, h: .43 }, DEED = { w: .56, h: .8 };
const DECKS = { chance: { x: -2.75, z: -2.75, color: '#c9672a', en: 'OPPORTUNITY', tr: 'FIRSAT' }, community: { x: 2.75, z: 2.75, color: '#2f659f', en: 'CITY FUND', tr: 'ŞEHİR FONU' } };
const BANK = new THREE.Vector3(9.9, 0, 9.9), POT = new THREE.Vector3(-EDGE, TOP, -EDGE);
const DENOMS = [500, 100, 50, 20, 10, 5, 1];
const NOTE_COLORS = { 1: '#eeece3', 5: '#ebc2c5', 10: '#eedd96', 20: '#bad9ad', 50: '#a7c4e3', 100: '#e2cd9f', 500: '#ecad78' };
const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";
const INK = '#24211c', PAPER = '#ede6d2', RED = '#9c2f25';
const SIM_HZ = 120;
// How hard a roller throws: horizontal speed grows with the distance to the middle of the board.
const THROW = { base: 2.2, per: .9, spread: .8, up: 1.6 };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const ease = value => 1 - (1 - value) ** 3;
const smooth = value => value * value * (3 - 2 * value);
const spread = amount => (Math.random() - .5) * 2 * amount;
const sideOf = index => Math.floor((((index % 40) + 40) % 40) / 10);
// Rotation that turns a tile's local +z toward the board's outer edge.
const tileYaw = index => [0, -PI / 2, PI, PI / 2][sideOf(index)];
const ROOMS = {
  light: { background: '#2c2621', lamp: 3.4, ambient: .55, env: .62 },
  dark: { background: '#0f0d0b', lamp: 2.9, ambient: .28, env: .38 },
};
const TABLES = { stone: 'walnut', bosphorus: 'felt', terracotta: 'oak' };
// Faces a blob can pull. eye: dots, or 'arc' for closed happy eyes; size/open scale the dots; brow: [raise, inner-end tilt]
// (brows only show when set); arms: where the hands go, in the blob's own space, with an optional side-to-side wiggle.
const MOODS = {
  neutral: { mouth: 'line' },
  happy: { eye: 'arc', mouth: 'smile', bounce: .22 },
  laugh: { eye: 'arc', mouth: 'open', mouthSize: [1.25, 1.1], bounce: .32, arms: { right: [-.55, 1.7, 1.65], left: [.55, 1.7, 1.65], wiggle: .08 } },
  surprised: { size: 1.3, open: 1.15, brow: [.12, 0], mouth: 'open', mouthSize: [.55, .9], bounce: .12, arms: { right: [-1.05, 3.2, 1.3], left: [1.05, 3.2, 1.3] } },
  sad: { size: .9, open: .75, brow: [0, .35], mouth: 'frown', slump: .14 },
  angry: { size: .95, open: .8, brow: [-.04, -.45], mouth: 'frown', mouthSize: [1, .7], shake: true, arms: { right: [-.85, 1.2, 1.8], left: [.85, 1.2, 1.8], wiggle: .1 } },
  think: { brow: [.1, .15], mouth: 'line', mouthSize: [.6, 1], tilt: .06, arms: { right: [-.3, 2.98, 1.7] } },
  wave: { eye: 'arc', mouth: 'smile', arms: { right: [-1.85, 4.3, .9], wiggle: .3 } },
};
// Where a seated blob sits, and where the seat camera puts your eyes (inside your own blob's head), in station coordinates.
const SEAT_BACK = -3.3, SEAT_EYE = new THREE.Vector3(0, 4.3, -3.4), LOOK = { yaw: 0, pitch: -.47, fov: 58 };
// A blob is a soft belly below and a domed head above, in seat coordinates (y = 0 is the tabletop).
const BLOB = { top: 4.7, crown: 3.2, radius: 1.45, eyeY: 3.66, eyeX: .56, mouthY: 3.34 };
function blobRadius(y) {
  if (y >= BLOB.crown) return BLOB.radius * Math.sqrt(Math.max(0, 1 - ((y - BLOB.crown) / (BLOB.top - BLOB.crown)) ** 2));
  return BLOB.radius + .14 * Math.sin(clamp((BLOB.crown - y) / BLOB.crown, 0, 1) * PI);
}
function blobProfile() {
  const points = [[0, -.6]];
  for (let i = 0; i <= 14; i++) { const y = -.6 + (BLOB.crown + .6) * i / 14; points.push([blobRadius(y), y]); }
  for (let i = 1; i <= 16; i++) { const a = i / 16 * PI / 2; points.push([BLOB.radius * Math.cos(a), BLOB.crown + (BLOB.top - BLOB.crown) * Math.sin(a)]); }
  return points;
}
// A point on the front of the blob at (x, y), pushed out from the surface by out.
const onBlob = (x, y, out = 0) => [x, y, Math.sqrt(Math.max(0, blobRadius(y) ** 2 - x * x)) + out];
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
  // Centre: title, skyline and the two card spaces.
  c.save(); c.translate(size / 2, size / 2); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = 'rgba(60,50,38,.16)';
  const sky = k * .9, base = -k * .9;
  c.beginPath(); c.moveTo(-k * 3, base);
  const skyline = [[-3, 0], [-2.6, .25], [-2.3, .25], [-2.2, .9], [-2.15, .9], [-2.1, .25], [-1.6, .25], [-1.55, .55], [-1.3, .7], [-1.05, .55], [-1.0, .25], [-.75, .25], [-.75, 1.25], [-.7, 1.42], [-.65, 1.25], [-.65, .3], [-.5, .3], [-.35, .62], [0, .82], [.35, .62], [.5, .3], [.65, .3], [.65, 1.25], [.7, 1.42], [.75, 1.25], [.75, .25], [1.1, .25], [1.1, .5], [1.4, .5], [1.4, .25], [1.9, .25], [1.95, .6], [2.05, 1.05], [2.15, .6], [2.2, .25], [3, 0]];
  for (const [x, y] of skyline) c.lineTo(x * k, base - y * sky * .9);
  c.closePath(); c.fill();
  c.fillStyle = RED; c.font = `700 ${k * .78}px ${SANS}`; c.fillText('ISTANBUL', 0, k * .05);
  c.fillStyle = INK; c.font = `600 ${k * .3}px ${SANS}`; c.letterSpacing = `${k * .12}px`; c.fillText('EXCHANGE', k * .06, k * .62); c.letterSpacing = '0px';
  c.font = `500 ${k * .1}px ${MONO}`; c.globalAlpha = .7; c.fillText('FORTUNES CHANGE · THE CITY REMAINS', 0, k * 1.0);
  c.font = `400 ${k * .08}px ${MONO}`; c.fillText('41.0082° N  ·  28.9784° E  ·  EST. 2026', 0, k * 1.2); c.globalAlpha = 1;
  for (const [deck, spec] of Object.entries(DECKS)) {
    c.save(); c.translate(spec.x * k, spec.z * k); c.rotate(PI / 4);
    c.setLineDash([k * .06, k * .045]); c.lineWidth = k * .014; c.strokeStyle = spec.color;
    c.beginPath(); c.roundRect(-CARD.w * k * .56, -CARD.h * k * .58, CARD.w * k * 1.12, CARD.h * k * 1.16, k * .08); c.stroke(); c.setLineDash([]);
    c.fillStyle = spec.color; c.font = `700 ${k * .16}px ${SANS}`; c.fillText(spec.en, 0, deck === 'chance' ? CARD.h * k * .74 : -CARD.h * k * .74);
    c.restore();
  }
  c.restore();
  // The board folds in half: a faint crease.
  c.fillStyle = 'rgba(0,0,0,.05)'; c.fillRect(size / 2 - 1.5, 0, 3, size);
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
  if (kind === 'felt') {
    c.drawImage(noiseCanvas(size, .18, [38, 88, 78]), 0, 0);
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
  c.strokeStyle = INK; c.lineWidth = 3; c.strokeRect(12, 12, 336, 496);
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
  const row = (label, value, y, bold) => { c.font = `${bold ? 600 : 400} 21px ${SANS}`; c.textAlign = 'left'; c.fillText(label, 40, y); c.textAlign = 'right'; c.font = `${bold ? 600 : 500} 21px ${MONO}`; c.fillText(value, 320, y); c.textAlign = 'center'; };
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

function cardCanvas(deck, id, lang, award) {
  const [canvas, c] = makeCanvas(760, 480), spec = DECKS[deck];
  c.fillStyle = '#f7f3e8'; c.fillRect(0, 0, 760, 480);
  c.fillStyle = spec.color; c.fillRect(0, 0, 760, 92);
  c.strokeStyle = spec.color; c.lineWidth = 8; c.strokeRect(4, 4, 752, 472);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 44px ${SANS}`;
  c.fillText(lang === 'tr' ? spec.tr : spec.en, 380, 50);
  c.fillStyle = INK; c.font = `500 36px ${SANS}`;
  const lines = wrapText(c, cardText(id, lang, award), 660);
  lines.forEach((line, i) => c.fillText(line, 380, 280 + (i - (lines.length - 1) / 2) * 46));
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

function plateCanvas(player, cash) {
  const [canvas, c] = makeCanvas(640, 200);
  c.fillStyle = '#f4efe2'; c.fillRect(0, 0, 640, 200);
  c.fillStyle = player.color || '#a75542'; c.fillRect(0, 0, 640, 30); c.fillRect(0, 186, 640, 14);
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  fitFont(c, player.name, 700, 70, SANS, 580); c.fillText(player.name, 320, cash == null ? 108 : 84);
  if (cash == null) return canvas;
  // The cash on the plate always equals the notes stacked in front of it.
  c.font = `600 46px ${MONO}`; c.fillStyle = player.bankrupt ? RED : '#3d372e';
  c.fillText(player.bankrupt ? 'BANKRUPT' : '₺' + Math.round(cash).toLocaleString('en-US'), 320, 148);
  return canvas;
}

// A speech bubble for chat lines and emotes, drawn above a character's head.
function bubbleCanvas(text) {
  const [canvas, c] = makeCanvas(512, 256);
  c.fillStyle = 'rgba(255,253,247,.97)'; c.strokeStyle = 'rgba(36,33,28,.35)'; c.lineWidth = 4;
  c.beginPath(); c.roundRect(12, 12, 488, 190, 44); c.moveTo(232, 200); c.lineTo(256, 246); c.lineTo(284, 200); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,253,247,.97)'; c.fillRect(234, 196, 48, 8);
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  const short = [...text].length <= 3;
  c.font = short ? `400 112px ${SANS}` : `500 36px ${SANS}`;
  let lines = short ? [text] : wrapText(c, text, 440);
  if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = lines[2].replace(/\s*\S*$/, '') + '…'; }
  lines.forEach((line, i) => c.fillText(line, 256, 107 + (i - (lines.length - 1) / 2) * 44));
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
const matrix = new THREE.Matrix4(), headAt = new THREE.Vector3(), shoulderAt = new THREE.Vector3(), reachTo = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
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
  constructor(container, { onSelect = () => {}, onReady, onError, onLook } = {}) {
    this.container = container;
    this.callbacks = { onSelect, onReady, onError, onLook };
    this.options = { selected: 1, theme: 'light', palette: 'stone', reducedMotion: false, animate: true, lang: 'en', viewer: null };
    this.materials = new Map(); this.geometries = new Map(); this.textures = new Map();
    this.tokens = new Map(); this.stations = new Map(); this.tiles = []; this.highlights = new Map();
    this.animations = []; this.ambient = []; this.listeners = []; this.characters = new Map();
    // 'orbit' circles the table; 'seat' puts the camera at your own chair (local games: the player whose turn it is).
    this.mode = 'orbit'; this.look = { ...LOOK }; this.targetLook = { ...LOOK }; this.eye = new THREE.Vector3(); this.eyeReady = false; this.locked = false;
    this.state = null; this.view = null; this.actionId = null;
    this.destroyed = false; this.failed = false; this.ready = false; this.frame = 0;
    this.focus = new THREE.Vector3(0, 0, 1.2); this.focusTarget = this.focus.clone(); this.focusZoom = 1; this.focusZoomTarget = 1;
    this.cameraState = { azimuth: 0, elevation: .9, zoom: 1 }; this.targetCamera = { ...this.cameraState };
    this.pointer = null; this.raycaster = new THREE.Raycaster(); this.pointerVector = new THREE.Vector2();
    this.whenReady = this.init().catch(error => this.fail(error));
  }

  async init() {
    await Promise.all([`700 40px ${SANS}`, `600 40px ${SANS}`, `500 40px ${MONO}`].map(font => document.fonts?.load(font).catch(() => {})));
    this.renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    await this.renderer.init();
    if (this.destroyed) { this.renderer.dispose(); return; }
    this.backend = this.renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.onDeviceLost = () => this.fail(new Error('The 3D graphics device was lost. Reload the page to set the table again.'));
    const canvas = this.renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;cursor:grab';
    canvas.setAttribute('aria-hidden', 'true'); canvas.dataset.boardCanvas = '3d';
    this.container.appendChild(canvas);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, .1, 120);
    this.buildLights();
    this.buildEnvironment();
    this.buildPipeline();
    this.board = new THREE.Group(); this.scene.add(this.board);
    this.pieces = new THREE.Group(); this.scene.add(this.pieces);
    this.effects = new THREE.Group(); this.scene.add(this.effects);
    this.buildTable();
    this.buildBoard();
    this.buildDecks();
    this.buildBank();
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
    this.lamp.shadow.camera.near = 8; this.lamp.shadow.camera.far = 40; this.lamp.shadow.bias = -.0003; this.lamp.shadow.normalBias = .015; this.lamp.shadow.radius = 3;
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

  buildTable() {
    const kind = TABLES[this.options.palette] || 'walnut';
    const map = this.texture('table:' + kind, () => woodCanvas(kind));
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(3, 3);
    const grain = this.texture('grain', () => noiseCanvas(256, .5), false);
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(40, 40);
    this.tableMesh?.removeFromParent();
    this.tableMesh = this.mesh(this.scene, this.geometry('table', () => new THREE.PlaneGeometry(90, 90)), this.material('table:' + kind, () => new THREE.MeshPhysicalMaterial({ map, roughness: kind === 'felt' ? .95 : .5, clearcoat: kind === 'felt' ? 0 : .35, clearcoatRoughness: .4, bumpMap: grain, bumpScale: kind === 'felt' ? .9 : .25, sheen: kind === 'felt' ? .6 : 0, sheenColor: new THREE.Color('#5b9a8c') })), [0, 0, 0], false);
    this.tableMesh.rotation.x = -PI / 2;
    const room = ROOMS[this.options.theme] || ROOMS.light;
    this.scene.background = new THREE.Color(room.background);
    this.scene.fog = new THREE.Fog(room.background, 34, 70);
    this.lamp.intensity = room.lamp; this.hemi.intensity = room.ambient; this.scene.environmentIntensity = room.env;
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
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const square of BOARD) {
      const at = pointAt(square.index), corner = square.index % 10 === 0, side = sideOf(square.index);
      const [w, d] = corner ? [CORNER, CORNER] : side % 2 ? [CORNER, 1] : [1, CORNER];
      const hit = new THREE.Mesh(new THREE.BoxGeometry(w, .06, d), hidden); hit.position.set(at.x, TOP, at.z); hit.userData.space = square.index; hit.userData.ownGeometry = true;
      this.board.add(hit);
      const buildings = new THREE.Group(); buildings.position.set(at.x, 0, at.z); buildings.rotation.y = tileYaw(square.index); this.board.add(buildings);
      this.tiles.push({ hit, buildings, houses: 0, chip: null, size: [w, d] });
    }
    this.selection = this.frameMesh('#f3c969', 1);
    this.selection.material.opacity = .55;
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

  buildDecks() {
    this.decks = {};
    for (const [deck, spec] of Object.entries(DECKS)) {
      const back = this.texture('back:' + deck, () => cardBackCanvas(deck));
      const edge = this.standard('#efe8d8', { roughness: .8 });
      const group = new THREE.Group(); group.position.set(spec.x, TOP, spec.z); group.rotation.y = PI / 4; this.pieces.add(group);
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

  buildBank() {
    const group = new THREE.Group(); group.position.copy(BANK); group.rotation.y = -PI / 4; this.pieces.add(group);
    const wood = this.physical('#6b4a2f', { roughness: .45, clearcoat: .5 });
    this.rbox(group, [4.6, .08, 1.5], wood, [0, .04, 0], .02);
    for (const z of [-.72, .72]) this.rbox(group, [4.6, .16, .06], wood, [0, .1, z], .02);
    for (let i = 0; i <= 7; i++) this.rbox(group, [.05, .14, 1.44], wood, [-2.28 + i * (4.56 / 7), .09, 0], .015);
    // One stack per denomination, highest on the left as the banker sees it.
    DENOMS.forEach((value, i) => {
      const stack = this.noteStack(value, 30);
      stack.position.set(-1.95 + i * (4.56 / 7), .08, .05); stack.rotation.y = PI / 2; stack.scale.set(.72, 1, .72);
      group.add(stack);
    });
    this.bankGroup = group;
    this.supply = new THREE.Group(); this.supply.position.set(BANK.x - 2.2, 0, BANK.z + .6); this.supply.rotation.y = -PI / 4; this.pieces.add(this.supply);
    this.supplyKey = '';
    this.potGroup = new THREE.Group(); this.pieces.add(this.potGroup); this.potShown = -1;
  }
  setSupply(houses, hotels) {
    const key = houses + ':' + hotels;
    if (this.supplyKey === key) return;
    this.supplyKey = key; this.clearGroup(this.supply);
    for (let i = 0; i < houses; i++) { const house = this.houseModel(false); house.position.set((i % 8) * .24 - .84, 0, Math.floor(i / 8) * .3); this.supply.add(house); }
    for (let i = 0; i < hotels; i++) { const hotel = this.houseModel(true); hotel.position.set((i % 4) * .46 - .7, 0, 1.35 + Math.floor(i / 4) * .32); this.supply.add(hotel); }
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
    this.bankGroup.updateWorldMatrix(true, false);
    return this.bankGroup.localToWorld(new THREE.Vector3(-1.95 + DENOMS.indexOf(value) * (4.56 / 7), .25, .05));
  }

  houseModel(hotel) {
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

  ownerChip(index, owner, mortgaged) {
    const tile = this.tiles[index];
    tile.chip?.removeFromParent(); tile.chip = null;
    if (!owner) return;
    const color = mortgaged ? '#6f6a62' : owner.color || '#69817a';
    const chip = this.cylinder(this.board, [.1, .1, .03, 28], this.physical(color, { roughness: .3, clearcoat: .8 }), [0, 0, 0]);
    const at = pointAt(index), yaw = tileYaw(index);
    chip.position.set(at.x + Math.sin(yaw) * .66, TOP + .015, at.z + Math.cos(yaw) * .66);
    tile.chip = chip;
  }

  tokenModel(kind, color, finish = 'pewter') {
    const group = new THREE.Group(); group.rotation.order = 'YXZ';
    // Die-cast pieces on an enamelled base in the player's colour, or painted figures on an ivory base.
    const cast = { pewter: ['#bfc0bd', '#45464a', '#e2e0d8', .32], gold: ['#dcb65e', '#8c6a28', '#f5df9e', .24], bronze: ['#b57a4b', '#5e3b22', '#dcaa7c', .36] }[finish];
    const metal = cast ? this.physical(cast[0], { metalness: 1, roughness: cast[3] }) : this.physical(color, { roughness: .3, clearcoat: 1, clearcoatRoughness: .08 });
    const dark = cast ? this.physical(cast[1], { metalness: 1, roughness: .45 }) : this.physical('#2b2723', { roughness: .4, clearcoat: .8 });
    const pale = cast ? this.physical(cast[2], { metalness: 1, roughness: .16 }) : this.physical('#f1ece0', { roughness: .3, clearcoat: .8 });
    const enamel = this.physical(cast ? color : '#efe9dc', { roughness: .25, clearcoat: 1, clearcoatRoughness: .1 });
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
    for (let index = 0; index < 2; index++) {
      const die = new THREE.Mesh(this.geometry('die', () => roundedBox(DIE, DIE, DIE, .055, 4)), materials);
      die.position.set(index ? .4 : -.4, TOP + DIE / 2, 1.8); die.castShadow = die.receiveShadow = true;
      die.quaternion.copy(this.diceOrientation(index ? 4 : 3, index));
      this.pieces.add(die); this.dice.push(die);
    }
  }
  diceOrientation(value, index) {
    const rotation = { 1: [0, 0, 0], 2: [-PI / 2, 0, 0], 3: [0, 0, PI / 2], 4: [0, 0, -PI / 2], 5: [PI / 2, 0, 0], 6: [PI, 0, 0] }[value] || [0, 0, 0];
    const result = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), index ? -.22 : .2).multiply(result);
  }

  // Simulate the whole throw first, then choose the starting spin that lands on the rolled faces.
  throwDice(values, release, duration) {
    const steps = Math.max(2, Math.round(duration / 1000 * SIM_HZ)), dt = 1 / SIM_HZ, radius = DIE * .7, wall = 4.1;
    const obstacles = [...Object.values(DECKS).map(spec => ({ x: spec.x, z: spec.z, r: .95 })), ...[...this.tokens.values()].map(entry => ({ x: entry.mesh.position.x, z: entry.mesh.position.z, r: .2, entry }))];
    const aim = new THREE.Vector3(spread(1.2), 0, spread(1.2));
    const sideways = new THREE.Vector3(-release.z, 0, release.x).normalize();
    const bodies = values.map((value, index) => {
      const p = release.clone().addScaledVector(sideways, index ? .2 : -.2);
      const flat = aim.clone().sub(p).setY(0), distance = flat.length();
      const v = flat.normalize().multiplyScalar(THROW.base + distance * THROW.per + Math.random() * THROW.spread); v.y = THROW.up;
      return { p, v, w: new THREE.Vector3(spread(14), spread(14), spread(14)), q: new THREE.Quaternion(), P: new Float32Array(steps * 3), Q: new Float32Array(steps * 4) };
    });
    const hits = [], roll = new THREE.Vector3(), spin = new THREE.Quaternion(), normal = new THREE.Vector3();
    for (let step = 0; step < steps; step++) {
      const drag = 7 * (step > steps * .65 ? 3 : 1) * dt;
      for (const body of bodies) {
        const { p, v, w } = body;
        v.y -= 30 * dt; p.addScaledVector(v, dt);
        const ground = TOP + radius;
        if (p.y <= ground) {
          p.y = ground;
          roll.set(v.z, 0, -v.x).divideScalar(radius);
          if (v.y < -1.2) { v.y *= -.4; v.x *= .84; v.z *= .84; w.lerp(roll, .6); w.y += spread(5); }
          else { v.y = 0; const speed = Math.hypot(v.x, v.z), next = Math.max(0, speed - drag); if (speed > 0) { v.x *= next / speed; v.z *= next / speed; } w.lerp(roll, .35); }
        }
        for (const axis of ['x', 'z']) if (Math.abs(p[axis]) > wall && p[axis] * v[axis] > 0) v[axis] *= -.5; // dice stay in the centre field
        for (const obstacle of obstacles) {
          normal.set(p.x - obstacle.x, 0, p.z - obstacle.z);
          const distance = normal.length(), reach = obstacle.r + radius * .75;
          if (distance >= reach || distance < 1e-4) continue;
          normal.divideScalar(distance); p.addScaledVector(normal, reach - distance);
          const closing = v.dot(normal);
          if (closing < 0) { v.addScaledVector(normal, -1.5 * closing); w.y += spread(9); if (obstacle.entry) hits.push({ step, entry: obstacle.entry }); }
        }
      }
      const [a, b] = bodies;
      normal.copy(b.p).sub(a.p);
      const gap = normal.length();
      if (gap < radius * 1.6 && gap > 1e-4) {
        normal.divideScalar(gap); a.p.addScaledVector(normal, (gap - radius * 1.6) / 2); b.p.addScaledVector(normal, (radius * 1.6 - gap) / 2);
        const closing = b.v.dot(normal) - a.v.dot(normal);
        if (closing < 0) { a.v.addScaledVector(normal, .8 * closing); b.v.addScaledVector(normal, -.8 * closing); }
      }
      for (const body of bodies) {
        const rate = body.w.length();
        if (rate > 1e-5) body.q.premultiply(spin.setFromAxisAngle(roll.copy(body.w).divideScalar(rate), rate * dt));
        body.p.toArray(body.P, step * 3); body.q.toArray(body.Q, step * 4);
      }
    }
    // Spin is independent of the starting pose, so this pose is guaranteed to end on the rolled face.
    bodies.forEach((body, index) => { body.start = body.q.clone().invert().multiply(this.diceOrientation(values[index], index)); });
    return elapsed => {
      const step = Math.min(steps - 1, Math.floor(elapsed / 1000 * SIM_HZ));
      bodies.forEach((body, index) => {
        const die = this.dice[index];
        die.quaternion.fromArray(body.Q, step * 4).multiply(body.start);
        die.position.fromArray(body.P, step * 3); die.position.y += support(die.quaternion) - radius;
      });
      while (hits.length && hits[0].step <= step) this.wobble(hits.shift().entry);
    };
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
    if (!station || station.place !== place) {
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
      station = { group, glow, money, deeds, plate, seat, place, cards: new Map(), wallet: null, moneyKey: '', deedKey: '', plateKey: '', characterKey: '' };
      this.stations.set(player.id, station);
    }
    return station;
  }
  setPlate(station, player, cash) {
    const key = player.name + player.color + player.bankrupt + cash;
    if (station.plateKey === key) return;
    station.plateKey = key; this.clearGroup(station.plate);
    const map = toTexture(plateCanvas(player, cash));
    // A folded tent card: two leaning faces meeting at the top.
    for (const side of [-1, 1]) {
      const face = new THREE.Mesh(this.geometry('plate', () => new THREE.PlaneGeometry(1.9, .6)), new THREE.MeshStandardMaterial({ map, roughness: .7, side: THREE.DoubleSide, transparent: player.bankrupt, opacity: player.bankrupt ? .45 : 1 }));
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

  // A soft clay blob in the player's chosen colour: dot eyes, a little mouth, stretchy arms, and whatever they
  // put on. The head group is the whole blob, so turning it to look around only moves the face.
  characterModel(player) {
    const group = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    group.add(body); body.add(head);
    const clay = this.physical(player.body || '#b4a3e3', { roughness: .64, sheen: .55, sheenRoughness: .45, sheenColor: '#ffffff' });
    const ink = this.standard('#1d1a29', { roughness: .22 });
    this.lathe(head, blobProfile(), clay, [0, 0, 0], 56);
    const eyes = [-1, 1].map(side => {
      const eye = new THREE.Group(); eye.position.set(...onBlob(side * BLOB.eyeX, BLOB.eyeY, -.03)); eye.rotation.set(-.2, Math.atan2(side * BLOB.eyeX, eye.position.z), 0); eye.userData.open = 1; head.add(eye);
      this.sphere(eye, .15, ink, [0, 0, 0], [1, 1.2, .5]);
      return eye;
    });
    // Closed, smiling eyes for happy faces.
    const arcs = [-1, 1].map(side => { const arc = this.shape(head, 'TorusGeometry', [.13, .038, 8, 20, PI], ink, onBlob(side * BLOB.eyeX, BLOB.eyeY - .05, .01)); arc.rotation.y = Math.atan2(side * BLOB.eyeX, arc.position.z); return arc; });
    const brows = [-1, 1].map(side => { const brow = this.rbox(head, [.26, .06, .06], ink, onBlob(side * BLOB.eyeX, BLOB.eyeY + .26, .01), .03); brow.userData.side = side; brow.rotation.y = Math.atan2(side * BLOB.eyeX, brow.position.z); return brow; });
    const mouth = new THREE.Group(); mouth.position.set(...onBlob(0, BLOB.mouthY, 0)); mouth.rotation.x = -.06; head.add(mouth);
    const line = this.rbox(mouth, [.36, .12, .08], ink, [0, 0, 0], .055);
    const smile = this.shape(mouth, 'TorusGeometry', [.2, .045, 10, 28, PI], ink, [0, .1, 0]); smile.rotation.z = PI;
    const frown = this.shape(mouth, 'TorusGeometry', [.18, .045, 10, 28, PI], ink, [0, -.1, 0]);
    const open = this.sphere(mouth, .19, ink, [0, 0, -.02], [1, .8, .45]);
    this.dressUp(head, player);
    // Arms run from a shoulder on the blob to a hand that moves freely; poseArms stretches them every frame.
    const arms = [-1, 1].map(side => {
      const shoulder = new THREE.Object3D(); shoulder.position.set(-side * 1.25, 2.2, .2); head.add(shoulder);
      const limb = this.mesh(group, this.geometry('limb', () => new THREE.CylinderGeometry(.14, .17, 1, 18, 1, true)), clay);
      const hand = new THREE.Group(); group.add(hand);
      this.sphere(hand, .3, clay, [0, 0, 0], [1, 1.1, .82]);
      this.sphere(hand, .12, clay, [side * .22, .06, .06], [1, 1.3, 1]);
      const rest = new THREE.Vector3(-side * 1.05, .3, 1.55);
      return { side, shoulder, limb, hand, rest, pos: rest.clone(), claim: null };
    });
    return { group, body, head, eyes, arcs, brows, mouths: { line, smile, frown, open }, arms, mood: 'neutral', base: 'neutral', timer: 0, tag: null };
  }
  // Hats, glasses and neckwear. Anything coloured takes the player's own colour.
  dressUp(head, player) {
    const accent = this.standard(player.color || '#7d6aa0', { roughness: .5 }), dark = this.standard('#2b2730', { roughness: .6 });
    const white = this.standard('#f6f3ec', { roughness: .6, side: THREE.DoubleSide }), ink = this.standard('#1d1a29', { roughness: .22 });
    const gold = this.physical('#d9b45e', { metalness: 1, roughness: .26, side: THREE.DoubleSide });
    const ring = (radius, tube, material, y) => { const mesh = this.shape(head, 'TorusGeometry', [radius, tube, 12, 48], material, [0, y, 0]); mesh.rotation.x = PI / 2; return mesh; };
    const rests = r => BLOB.crown + (BLOB.top - BLOB.crown) * Math.sqrt(Math.max(0, 1 - (r / BLOB.radius) ** 2)); // where the dome is r wide
    const shell = cut => { const mesh = this.mesh(head, this.geometry('shell' + cut, () => new THREE.SphereGeometry(1, 48, 20, 0, PI * 2, 0, cut)), accent, [0, BLOB.crown, 0]); mesh.scale.set(BLOB.radius * 1.04, (BLOB.top - BLOB.crown) * 1.035, BLOB.radius * 1.04); return BLOB.crown + (BLOB.top - BLOB.crown) * 1.035 * Math.cos(cut); };
    switch (player.hat) {
      case 'fez': {
        const fez = this.cylinder(head, [.5, .7, .78, 40], accent, [0, rests(.7) + .36, 0]); fez.rotation.z = -.08;
        this.cylinder(fez, [.018, .018, .55, 8], ink, [.24, .255, 0]).rotation.z = 1.06;
        this.cylinder(fez, [.07, .05, .2, 12], ink, [.5, .03, 0]);
        break;
      }
      case 'top': { const y = rests(.78); this.cylinder(head, [.74, .78, 1, 40], dark, [0, y + .46, 0]); this.cylinder(head, [.8, .8, .18, 40], accent, [0, y + .1, 0]); this.cylinder(head, [1.12, 1.12, .05, 48], dark, [0, y - .02, 0]); break; }
      case 'bowler': { const y = rests(.8); this.mesh(head, this.geometry('bowlerDome', () => new THREE.SphereGeometry(.8, 40, 16, 0, PI * 2, 0, PI / 2)), dark, [0, y - .02, 0]).scale.y = .95; this.cylinder(head, [.815, .815, .14, 40], accent, [0, y + .06, 0]); ring(.98, .07, dark, y - .01); break; }
      case 'beanie': { const rim = shell(.98); ring(1.15, .11, accent, rim + .02); this.sphere(head, .25, white, [0, BLOB.top + .2, 0]); break; }
      case 'cap': {
        const rim = shell(.9); this.sphere(head, .07, accent, [0, BLOB.top + .05, 0]);
        const visor = this.mesh(head, this.geometry('visor', () => new THREE.CylinderGeometry(.72, .72, .05, 32, 1, false, -PI / 2, PI)), accent, [0, rim - .02, .78]); visor.rotation.x = .12;
        break;
      }
      case 'beret': { this.sphere(head, 1.06, accent, [.12, BLOB.top - .12, 0], [1, .3, 1]).rotation.z = -.2; this.cylinder(head, [.03, .03, .14, 8], accent, [.06, BLOB.top + .17, 0]); break; }
      case 'party': { const cone = this.shape(head, 'ConeGeometry', [.42, 1.05, 32], accent, [.1, BLOB.top + .38, 0]); cone.rotation.z = -.14; this.sphere(cone, .12, white, [0, .55, 0]); break; }
      case 'crown': {
        const y = rests(.62); this.cylinder(head, [.62, .6, .3, 40, 1, true], gold, [0, y + .12, 0]);
        for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; this.shape(head, 'ConeGeometry', [.1, .26, 12], gold, [Math.sin(a) * .6, y + .39, Math.cos(a) * .6]); this.sphere(head, .055, accent, [Math.sin(a) * .63, y + .1, Math.cos(a) * .63]); }
        break;
      }
    }
    // Glasses sit just in front of the eyes, on a plane across the face.
    const plane = onBlob(0, BLOB.eyeY)[2] + .08, style = player.glasses;
    if (['round', 'square', 'sun', 'thick'].includes(style)) {
      const square = style === 'square' || style === 'thick', rim = square ? .27 : .22, half = square ? .19 : .22;
      const frame = style === 'round' ? gold : style === 'square' ? dark : ink;
      for (const side of [-1, 1]) {
        const ringMesh = this.shape(head, 'TorusGeometry', [rim, style === 'thick' ? .065 : .032, 10, square ? 4 : 36], frame, [side * BLOB.eyeX, BLOB.eyeY, plane]);
        ringMesh.rotation.set(0, side * .12, square ? PI / 4 : 0);
        if (style === 'sun') this.shape(head, 'CircleGeometry', [rim, 32], this.physical('#141218', { roughness: .08, clearcoat: 1 }), [side * BLOB.eyeX, BLOB.eyeY, plane - .01]).rotation.y = side * .12;
      }
      this.cylinder(head, [.025, .025, 2 * (BLOB.eyeX - half) + .04, 8], frame, [0, BLOB.eyeY + .04, plane + .01]).rotation.z = PI / 2;
    } else if (style === 'monocle') {
      this.shape(head, 'TorusGeometry', [.22, .03, 10, 36], gold, [BLOB.eyeX, BLOB.eyeY, plane]).rotation.y = .12;
      this.cylinder(head, [.012, .012, .87, 6], gold, [BLOB.eyeX + .21, BLOB.eyeY - .63, plane - .12]).rotation.z = .16;
    }
    // Neckwear sits on the chest, just under the mouth.
    const chest = (y, out) => onBlob(0, y, out);
    const bowtie = (y, out = .1) => {
      const knot = new THREE.Group(); knot.position.set(...chest(y, out)); head.add(knot);
      for (const side of [-1, 1]) this.sphere(knot, .3, accent, [side * .3, 0, 0], [1.1, .78, .5]).rotation.z = side * .18;
      this.sphere(knot, .13, accent, [0, 0, .06], [1, 1.05, .7]);
    };
    const collar = () => this.cylinder(head, [blobRadius(2.98) + .04, blobRadius(2.68) + .04, .32, 48, 1, true], white, [0, 2.84, 0]);
    switch (player.neck) {
      case 'bowtie': bowtie(2.8, .08); break;
      case 'formal': {
        collar();
        const vee = this.mesh(head, this.geometry('shirtVee', () => { const shape = new THREE.Shape(); shape.moveTo(-.42, 0); shape.lineTo(.42, 0); shape.lineTo(0, -.58); shape.closePath(); return new THREE.ShapeGeometry(shape); }), white, chest(2.72, .015), false);
        vee.rotation.x = -.04;
        bowtie(2.62);
        break;
      }
      case 'tie': {
        collar();
        this.sphere(head, .13, accent, chest(2.6, .06), [1.1, 1, .7]);
        const blade = this.mesh(head, this.geometry('tieBlade', () => new THREE.CylinderGeometry(.12, .19, 1, 4, 1, false, PI / 4)), accent, chest(2.05, .05)); blade.scale.z = .28; blade.rotation.x = -.06;
        const tip = this.mesh(head, this.geometry('tieTip', () => new THREE.ConeGeometry(.19, .22, 4, 1, false, PI / 4)), accent, chest(1.44, .07)); tip.scale.z = .28; tip.rotation.x = PI;
        break;
      }
      case 'scarf': {
        ring(blobRadius(2.92) + .02, .14, accent, 2.92).scale.z = .75;
        this.rbox(head, [.36, .9, .12], accent, [.42, 2.38, onBlob(.42, 2.38, .17)[2]], .05).rotation.set(-.05, 0, .1);
        this.rbox(head, [.34, .7, .12], accent, [.08, 2.48, onBlob(.08, 2.48, .2)[2]], .05).rotation.set(-.05, 0, -.08);
        break;
      }
    }
  }
  setCharacter(station, player) {
    const key = [player.body, player.color, player.hat, player.glasses, player.neck].join();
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
    character.brows.forEach(brow => { brow.visible = Boolean(face.brow); if (face.brow) { brow.position.y = BLOB.eyeY + .26 + face.brow[0]; brow.rotation.z = -brow.userData.side * face.brow[1]; } });
    for (const [name, mesh] of Object.entries(character.mouths)) { mesh.visible = name === face.mouth; mesh.scale.set(face.mouthSize?.[0] ?? 1, face.mouthSize?.[1] ?? 1, 1); }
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
  // Show a line of chat (or an emote) above a character, moving their mouth while it is read out.
  say(id, text, duration = 3200, talk = true) {
    const character = this.characters.get(id);
    if (!character || this.failed || this.destroyed) return;
    if (character.bubble) { character.bubble.removeFromParent(); character.bubble.material.map.dispose(); character.bubble.material.dispose(); }
    const map = toTexture(bubbleCanvas(text));
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false }));
    bubble.position.set(0, 5.35, .5); bubble.renderOrder = 20; bubble.userData.ownMaterial = bubble.userData.ownMap = true;
    character.group.add(bubble); character.bubble = bubble;
    this.schedule(0, duration, {
      tick: (progress, elapsed) => {
        const pop = Math.min(1, elapsed / 160), fade = progress > .92 ? (1 - progress) / .08 : 1;
        bubble.scale.set(4 * pop, 2 * pop, 1); bubble.material.opacity = fade;
        if (talk && character.bubble === bubble && progress < .9) { for (const [name, mesh] of Object.entries(character.mouths)) mesh.visible = name === 'open'; character.mouths.open.scale.set(.85, .25 + Math.abs(Math.sin(elapsed / 75)) * .95, 1); }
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

  tokenSpot(id) {
    const view = this.view, position = view.positions[id], jailed = position === 10 && view.jail[id];
    const peers = view.order.filter(other => !view.bankrupt[other] && view.positions[other] === position && (position !== 10 || Boolean(view.jail[other]) === Boolean(jailed)));
    const count = peers.length, order = Math.max(0, peers.indexOf(id));
    if (position === 10) {
      if (jailed) return new THREE.Vector3(-HALF + CORNER - .5 + ((order % 2) - .5) * (count > 1 ? .4 : 0), TOP, HALF - CORNER + .5 + (Math.floor(order / 2) - (Math.ceil(count / 2) - 1) / 2) * .4);
      const [x, z] = [[-5.8, 4.8], [-5.8, 5.3], [-5.75, 5.8], [-5.25, 5.8], [-4.75, 5.8], [-5.55, 5.55]][order % 6];
      return new THREE.Vector3(x, TOP, z);
    }
    const at = pointAt(position), yaw = tileYaw(position), cols = count > 1 ? 2 : 1, rows = Math.ceil(count / cols), corner = position % 10 === 0;
    const ox = cols > 1 ? ((order % 2) - .5) * (corner ? .6 : .44) : 0, oz = (rows > 1 ? (Math.floor(order / 2) - (rows - 1) / 2) * .38 : 0) + (corner ? 0 : .14);
    at.x += ox * Math.cos(yaw) + oz * Math.sin(yaw); at.z += -ox * Math.sin(yaw) + oz * Math.cos(yaw);
    return at;
  }
  placeTokens(except = null) {
    for (const [id, entry] of this.tokens) if (id !== except && !entry.moving) { entry.mesh.position.copy(this.tokenSpot(id)); entry.mesh.rotation.y = tileYaw(this.view.positions[id]) + PI; }
  }

  // Bring every object in line with this.view; cheap when nothing changed.
  syncAll() {
    const state = this.state, view = this.view, isGame = state && state.kind !== 'lobby';
    const players = isGame ? state.players : [];
    const live = new Set();
    for (const player of players) {
      if (view.bankrupt[player.id]) continue;
      live.add(player.id);
      const style = player.token + ':' + player.color + ':' + player.finish;
      let entry = this.tokens.get(player.id);
      if (!entry || entry.style !== style) {
        entry?.mesh.removeFromParent();
        entry = { mesh: this.tokenModel(player.token, player.color, player.finish), style, moving: false };
        this.tokens.set(player.id, entry); this.pieces.add(entry.mesh);
      }
    }
    for (const [id, entry] of this.tokens) if (!live.has(id)) { entry.mesh.removeFromParent(); this.tokens.delete(id); }
    this.placeTokens();
    for (const square of BOARD) {
      // A space no longer in the game (e.g. after leaving to the lobby) still gets its chip and buildings cleared.
      if (!(square.index in view.owners) && !this.tiles[square.index].chipKey && !this.tiles[square.index].houses) continue;
      const houses = view.houses[square.index] || 0;
      if (this.tiles[square.index].houses !== houses) this.rebuildBuildings(square.index, houses);
      const owner = players.find(p => p.id === view.owners[square.index]);
      const chipKey = (owner?.id || '') + (view.mortgaged[square.index] ? 'm' : '');
      if (this.tiles[square.index].chipKey !== chipKey) { this.tiles[square.index].chipKey = chipKey; this.ownerChip(square.index, owner, view.mortgaged[square.index]); }
    }
    const viewer = Math.max(0, players.findIndex(p => p.id === this.options.viewer));
    const seated = new Set();
    players.forEach((player, index) => {
      seated.add(player.id);
      const station = this.ensureStation(player, index, players.length, viewer), cash = view.cash[player.id] ?? player.cash;
      this.setPlate(station, { ...player, bankrupt: view.bankrupt[player.id] ?? player.bankrupt }, cash);
      this.setMoney(station, cash);
      this.setDeeds(station, player.id);
      this.setCharacter(station, { ...player, bankrupt: view.bankrupt[player.id] ?? player.bankrupt });
      station.glow.material.opacity = view.turn === player.id ? .32 : 0;
    });
    const waiting = !isGame && Array.isArray(state?.players) ? state.players : [];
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
    if (before.palette !== this.options.palette || before.theme !== this.options.theme) this.buildTable();
    const isGame = state && state.kind !== 'lobby';
    const incomingId = state?.lastAction?.id ?? state?.revision ?? null;
    const isNew = incomingId !== this.actionId;
    const animate = Boolean(this.options.animate && !this.options.reducedMotion && isNew && previous && isGame && previous.kind !== 'lobby' && state.events?.length);
    if (!isNew && this.animations.length) {
      // Re-renders (selection, language) keep the running replay; only the selection frame moves.
      this.state = state;
      if (Number.isInteger(this.options.selected)) this.placeFrame(this.selection, this.options.selected);
      this.requestFrame(); return;
    }
    this.finishAnimations();
    this.state = state; this.actionId = incomingId;
    if (!animate) { this.view = this.viewFrom(state); this.syncAll(); return; }
    this.view ??= this.viewFrom(previous);
    this.syncAll();
    const { steps, total } = eventTimeline(state.events, false);
    for (const step of steps) {
      const handler = this.handler(step.event, step.duration);
      if (handler) this.schedule(step.at, step.duration, handler);
    }
    this.schedule(total, 0, { finish: () => { this.view = this.viewFrom(this.state); this.syncAll(); this.focusTarget.set(0, 0, 1.2); this.focusZoomTarget = 1; } });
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
        let points = [];
        return {
          begin: () => {
            const token = entry(); if (!token) return;
            token.moving = true;
            const start = token.mesh.position.clone();
            view.positions[event.playerId] = event.path.at(-1);
            if (event.jump) { view.jail[event.playerId] = true; points = [start, this.tokenSpot(event.playerId)]; view.jail[event.playerId] = false; }
            else if (event.fly) points = [start, this.tokenSpot(event.playerId)];
            else points = [start, ...event.path.map((index, i) => i === event.path.length - 1 ? this.tokenSpot(event.playerId) : pointAt(index))];
            this.placeTokens(event.playerId);
          },
          tick: progress => {
            const token = entry(); if (!token || points.length < 2) return;
            const mesh = token.mesh;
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
            this.focusTarget.set(mesh.position.x * .7, 0, mesh.position.z * .7); this.focusZoomTarget = 1.45;
          },
          finish: () => { const token = entry(); if (!token) return; token.moving = false; token.mesh.rotation.z = 0; token.mesh.rotation.x = 0; if (points.length) token.mesh.position.copy(points.at(-1)); },
        };
      }
      case 'land': case 'own': case 'rentFree': case 'unsold': case 'declined': case 'auction':
        return { begin: () => this.pulse(event.space ?? event.property, event.type === 'rentFree' ? '#9fd6a0' : '#ffd27a', Math.max(700, duration)) };
      case 'jail': case 'jailStay':
        return { begin: () => { if (event.type === 'jail') { view.jail[event.playerId] = true; view.positions[event.playerId] = 10; this.placeTokens(); } this.pulse(10, '#ff6a5a', 900); this.express(event.playerId, 'sad', 2400); } };
      case 'release':
        return { begin: () => { view.jail[event.playerId] = false; this.placeTokens(); this.express(event.playerId, 'happy'); } };
      case 'card': return this.cardHandler(event, duration);
      case 'pay': return this.payHandler(event, duration);
      case 'buy': return this.deedFlight(event.playerId, event.property, duration);
      case 'bid': return { begin: () => this.express(event.playerId, 'think', 1200) };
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

  // Drawing a card: it flies off the deck into the drawer's hand, they read it, then hold it up for the table
  // (in your own seat view, your hand keeps holding it up for you) before it goes back under the deck or to its holder.
  cardHandler(event, duration) {
    const spec = DECKS[event.deck], keep = event.card.endsWith('-pass');
    let card, start, lifted, home, flat, held;
    const front = () => this.texture(`card:${event.card}:${this.options.lang}:${this.state?.settings?.salary}:${this.state?.settings?.doubleSalaryOnGo}`, () => cardCanvas(event.deck, event.card, this.options.lang, (this.state?.settings?.salary || 0) * (this.state?.settings?.doubleSalaryOnGo ? 2 : 1)));
    const show = new THREE.Vector3(), forward = new THREE.Vector3(), target = new THREE.Quaternion(), heldTurn = new THREE.Quaternion(), helper = new THREE.Object3D(), edge = new THREE.Vector3();
    const mine = () => this.mode === 'seat' && this.seatOwner() === event.playerId;
    return {
      begin: () => {
        card = new THREE.Group();
        const plane = this.geometry('cardPlane', () => new THREE.PlaneGeometry(CARD.w, CARD.h));
        // Self-lit print: the raised card faces the viewer, away from the lamp, and must stay readable.
        const face = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ map: front(), roughness: .6, emissive: '#ffffff', emissiveMap: front(), emissiveIntensity: .55 })); face.position.z = .004; face.userData.ownMaterial = true;
        const back = new THREE.Mesh(plane, this.material('cardBack' + event.deck, () => new THREE.MeshStandardMaterial({ map: this.texture('back:' + event.deck, () => cardBackCanvas(event.deck)), roughness: .6 }))); back.rotation.y = PI; back.position.z = -.004;
        face.castShadow = back.castShadow = true;
        card.add(face, back); this.effects.add(card);
        const deck = this.decks[event.deck];
        this.setDeck(event.deck, Math.max(0, deck.count - 1));
        start = new THREE.Vector3(spec.x, TOP + (deck.height || .1) + .01, spec.z); lifted = start.clone().setY(start.y + .5);
        flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 4).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PI / 2));
        home = keep ? this.stationAnchor(event.playerId, new THREE.Vector3(2.6, .05, .95)) : start.clone();
        const station = this.stations.get(event.playerId);
        if (station) {
          station.group.updateWorldMatrix(true, false);
          held = station.group.localToWorld(new THREE.Vector3(-.2, 2.65, .1));
          helper.position.copy(held); helper.lookAt(station.group.localToWorld(SEAT_EYE.clone())); heldTurn.copy(helper.quaternion);
        } else { held = lifted.clone(); heldTurn.copy(flat); }
        card.position.copy(start); card.quaternion.copy(flat);
        // The drawer's hand catches the card by its lower edge and follows it.
        const grip = () => { if (!card?.parent) return held; card.updateWorldMatrix(true, false); return card.localToWorld(edge.set(0, -CARD.h / 2 + .06, -.03)); };
        if (mine()) this.gesture(event.playerId, 1, 0, duration * .84, [[.3 / .84, grip], [.8 / .84, grip]]);
        else this.gesture(event.playerId, 1, 0, duration * .5, [[.52, grip], [.72, grip]]);
      },
      tick: progress => {
        if (!card) return;
        if (progress > .28 && !card.userData.seen) { card.userData.seen = true; this.express(event.playerId, 'surprised', 1500); }
        if (mine()) show.copy(held);
        else {
          // Held up for the viewer at the distance where it fills the same part of the view in either camera.
          this.camera.getWorldDirection(forward);
          show.copy(this.camera.position).addScaledVector(forward, 2.34 / Math.tan(this.camera.fov * PI / 360)); show.y -= .35 * (this.mode === 'seat' ? .5 : 1);
        }
        helper.position.copy(show); helper.lookAt(this.camera.position); target.copy(helper.quaternion);
        if (progress < .1) { card.position.lerpVectors(start, lifted, ease(progress / .1)); card.quaternion.copy(flat); }
        else if (progress < .26) { const t = smooth((progress - .1) / .16); card.position.lerpVectors(lifted, held, t); card.position.y += Math.sin(t * PI) * .8; card.quaternion.slerpQuaternions(flat, heldTurn, t); }
        else if (progress < .36) { card.position.copy(held); card.quaternion.copy(heldTurn); }
        else if (progress < .48) { const t = smooth((progress - .36) / .12); card.position.lerpVectors(held, show, t); card.quaternion.slerpQuaternions(heldTurn, target, t); }
        else if (progress < .84) { card.position.copy(show); card.position.y += Math.sin((progress - .48) * 9) * .03; card.quaternion.copy(target); }
        else { const t = smooth((progress - .84) / .16); card.position.lerpVectors(show, home, t); card.position.y += Math.sin(t * PI) * .6; card.quaternion.slerpQuaternions(target, flat, t); }
      },
      finish: () => {
        if (card) { card.removeFromParent(); card.children[0].material.dispose(); }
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
          note.position.copy(from); note.rotation.y = spread(PI); note.userData = { from, to, delay: lead + Math.min(.26, i * .045) }; this.effects.add(note);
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
    let card, from, to;
    const target = new THREE.Quaternion(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    return {
      begin: () => {
        from = BANK.clone().add(new THREE.Vector3(0, .3, 0));
        this.view.owners[index] = playerId;
        const station = this.stations.get(playerId);
        if (station) this.setDeeds(station, playerId, { hold: index });
        const placed = station?.cards.get('d' + index);
        card = this.sheet(this.effects, DEED.w, DEED.h, this.texture(`deed:${index}:`, () => deedCanvas(BOARD[index], false)), [0, 0, 0]);
        card.castShadow = true;
        if (placed) { placed.updateWorldMatrix(true, false); to = placed.getWorldPosition(new THREE.Vector3()); placed.getWorldQuaternion(target); }
        else { to = this.stationAnchor(playerId, new THREE.Vector3(0, .05, .95)); target.copy(card.quaternion); }
        this.gesture(playerId, -1, duration * .3, duration * .7, [[.55, to.clone().add(new THREE.Vector3(0, .8, 0))], [.85, to.clone().add(new THREE.Vector3(0, .12, 0))]]);
        this.pulse(index, '#ffd27a', 900);
        this.express(playerId, 'happy');
      },
      tick: progress => {
        const t = smooth(progress);
        card.position.lerpVectors(from, to, t); card.position.y += Math.sin(t * PI) * 2.2;
        card.quaternion.copy(target).premultiply(spin.setFromAxisAngle(up, (1 - t) * PI * 2));
        card.scale.setScalar(1 + Math.sin(t * PI) * .5);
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
    // Jump every pending step to its end, in order, so the table matches the latest state.
    for (let guard = 0; guard < 8 && this.animations.length; guard++) {
      const list = this.animations.sort((a, b) => a.start - b.start); this.animations = [];
      for (const animation of list) {
        if (!animation.begun) { animation.begun = true; animation.begin?.(); }
        animation.tick?.(1, animation.duration); animation.finish?.();
      }
    }
  }

  bindControls() {
    const canvas = this.renderer.domElement;
    const listen = (target, name, handler, options) => { target.addEventListener(name, handler, options); this.listeners.push(() => target.removeEventListener(name, handler, options)); };
    listen(canvas, 'pointerdown', event => {
      if (event.button !== 0 || this.pointer) return;
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, initialX: event.clientX, initialY: event.clientY, dragged: false };
      if (!this.locked) { canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing'; }
    });
    listen(canvas, 'pointermove', event => {
      // Mouse look: with the pointer locked, moving the mouse turns your head like a first-person game.
      if (this.locked) { this.turnHead(-event.movementX * .0025, -event.movementY * .0025); return; }
      if (!this.pointer || event.pointerId !== this.pointer.id) return;
      const dx = event.clientX - this.pointer.x, dy = event.clientY - this.pointer.y;
      this.pointer.dragged ||= Math.hypot(event.clientX - this.pointer.initialX, event.clientY - this.pointer.initialY) > 5;
      if (this.pointer.dragged) {
        if (this.mode === 'seat') this.turnHead(dx * .005, dy * .004);
        else { this.targetCamera.azimuth -= dx * .008; this.targetCamera.elevation = clamp(this.targetCamera.elevation + dy * .006, .42, 1.45); this.requestFrame(); }
      }
      this.pointer.x = event.clientX; this.pointer.y = event.clientY;
    });
    const release = event => {
      if (!this.pointer || this.pointer.id !== event.pointerId) return;
      const select = !this.pointer.dragged && event.type === 'pointerup'; this.pointer = null; canvas.style.cursor = 'grab';
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (!select) return;
      const rect = canvas.getBoundingClientRect();
      if (this.locked) this.selectAt(rect.left + rect.width / 2, rect.top + rect.height / 2); else this.selectAt(event.clientX, event.clientY);
    };
    listen(canvas, 'pointerup', release); listen(canvas, 'pointercancel', release); listen(canvas, 'lostpointercapture', release);
    listen(canvas, 'wheel', event => { event.preventDefault(); this.zoom(clamp(-event.deltaY * .01, -2, 2)); }, { passive: false });
    listen(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.callbacks.onLook?.(this.locked); });
  }
  turnHead(yaw, pitch) {
    this.targetLook.yaw = clamp(this.targetLook.yaw + yaw, -2.4, 2.4);
    this.targetLook.pitch = clamp(this.targetLook.pitch + pitch, -1.3, .3);
    this.requestFrame();
  }
  // Seat view looks out through your own blob's eyes: its head is hidden, its hands stay in view when they act.
  setMode(mode) {
    this.mode = mode === 'seat' ? 'seat' : 'orbit';
    this.targetLook = { ...LOOK }; this.eyeReady = false;
    if (this.mode !== 'seat') this.lockLook(false);
    if (this.ready && !this.failed) { this.syncAll(); this.requestFrame(); }
  }
  seatOwner() { return this.options.viewer ?? this.view?.turn ?? this.view?.order?.[0] ?? null; }
  lockLook(on = true) {
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    if (on && this.mode === 'seat') canvas.requestPointerLock?.()?.catch?.(() => {});
    else if (!on && document.pointerLockElement === canvas) document.exitPointerLock();
  }

  selectAt(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerVector.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointerVector, this.camera);
    const hit = this.raycaster.intersectObjects(this.tiles.map(tile => tile.hit), false)[0];
    if (hit) this.callbacks.onSelect(hit.object.userData.space);
  }
  zoom(delta) {
    if (!this.ready || this.failed) return;
    if (this.mode === 'seat') this.targetLook.fov = clamp(this.targetLook.fov * Math.exp(-delta * .1), 26, 72);
    else this.targetCamera.zoom = clamp(this.targetCamera.zoom * Math.exp(delta * .13), .7, 2.6);
    this.requestFrame();
  }
  rotate(delta) { if (this.ready && !this.failed) { if (this.mode === 'seat') this.turnHead(-delta, 0); else { this.targetCamera.azimuth += delta; this.requestFrame(); } } }
  resetCamera() { if (this.ready && !this.failed) { this.targetCamera = { azimuth: 0, elevation: .9, zoom: 1 }; this.targetLook = { ...LOOK }; this.requestFrame(); } }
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
    const factor = this.options.reducedMotion ? 1 : .2;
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
      // Far enough back that the seated characters stay in frame.
      const distance = 36 / Math.min(1.2, this.camera.aspect) / zoom / this.focusZoom;
      this.camera.position.set(Math.sin(azimuth) * Math.cos(elevation) * distance, Math.sin(elevation) * distance, Math.cos(azimuth) * Math.cos(elevation) * distance).add(this.focus);
      this.camera.lookAt(this.focus);
    }
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const own = seat ? this.seatOwner() : null;
    for (const [id, character] of this.characters) { character.head.visible = id !== own; if (character.bubble) character.bubble.visible = id !== own; }
    // Blobs turn toward whatever is happening on the board.
    for (const [id, character] of this.characters) {
      const station = this.stations.get(id);
      if (!station || id === own) continue;
      const head = character.head.getWorldPosition(headAt), dx = this.focusTarget.x - head.x, dz = this.focusTarget.z - head.z;
      head.y += BLOB.eyeY;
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
    try {
      if (this.pipeline) this.pipeline.render(); else this.renderer.render(this.scene, this.camera);
    } catch (error) {
      if (this.pipeline) { console.warn('Post-processing failed; rendering directly.', error); this.pipeline = null; } else return this.fail(error);
    }
    if (this.animations.length || this.ambient.length || moving) this.requestFrame();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true; cancelAnimationFrame(this.frame); this.frame = 0;
    this.lockLook(false); clearInterval(this.blinker);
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
