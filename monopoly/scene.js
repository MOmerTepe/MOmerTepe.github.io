// Istanbul Exchange's 3D table, drawn with Three.js's WebGPU renderer (it falls back to WebGL 2).
// A printed board, title deeds, banknotes, card decks and die-cast pieces sit under a warm lamp,
// and every game event is replayed in order from state.events. Three.js 0.186.1 (MIT) is vendored.
import * as THREE from 'three/webgpu';
import { pass, mrt, normalView, screenUV, builtinAOContext } from 'three/tsl';
import { ao } from './vendor/addons/GTAONode.js';
import { bloom } from './vendor/addons/BloomNode.js';
import { BOARD, GROUPS, cardText } from './board.js?v=20261209-1';
import { eventTimeline } from './graphics.js?v=20261209-1';

const PI = Math.PI, W = 12.2, HALF = W / 2, CORNER = 1.6, TOP = .1, DIE = .42, EDGE = HALF - CORNER / 2;
const CARD = { w: 1.9, h: 1.2, t: .008 }, NOTE = { w: .86, h: .43 }, DEED = { w: .56, h: .8 };
const DECKS = { chance: { x: -2.75, z: -2.75, color: '#c9672a', en: 'OPPORTUNITY', tr: 'FIRSAT' }, community: { x: 2.75, z: 2.75, color: '#2f659f', en: 'CITY FUND', tr: 'ŞEHİR FONU' } };
const BANK = new THREE.Vector3(9.9, 0, 9.9), POT = new THREE.Vector3(-EDGE, TOP, -EDGE);
const DENOMS = [500, 100, 50, 20, 10, 5, 1];
const NOTE_COLORS = { 1: '#eeece3', 5: '#ebc2c5', 10: '#eedd96', 20: '#bad9ad', 50: '#a7c4e3', 100: '#e2cd9f', 500: '#ecad78' };
const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";
const INK = '#24211c', PAPER = '#ede6d2', RED = '#9c2f25';
const SIM_HZ = 120;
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

function plateCanvas(player) {
  const [canvas, c] = makeCanvas(640, 200);
  c.fillStyle = '#f4efe2'; c.fillRect(0, 0, 640, 200);
  c.fillStyle = player.color || '#a75542'; c.fillRect(0, 0, 640, 36); c.fillRect(0, 164, 640, 36);
  c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle';
  fitFont(c, player.name, 700, 84, SANS, 580); c.fillText(player.name, 320, 104);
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
  const [canvas, c] = makeCanvas(256, 256), [bump, b] = makeCanvas(256, 256);
  c.fillStyle = '#f3efe4'; c.fillRect(0, 0, 256, 256); b.fillStyle = '#fff'; b.fillRect(0, 0, 256, 256);
  for (const [x, y] of pips[value]) {
    const cx = 128 + x * 62, cy = 128 + y * 62, r = value === 1 ? 30 : 23;
    // Drilled, painted pips: dark centre, a lit lower rim.
    const g = c.createRadialGradient(cx - r * .3, cy - r * .3, r * .1, cx, cy, r);
    g.addColorStop(0, value === 1 ? '#6e1d14' : '#0c0b0a'); g.addColorStop(.8, value === 1 ? '#a3372a' : '#2c2a27'); g.addColorStop(1, '#bdb6a6');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, PI * 2); c.fill();
    const h = b.createRadialGradient(cx, cy, 0, cx, cy, r); h.addColorStop(0, '#000'); h.addColorStop(.85, '#333'); h.addColorStop(1, '#fff');
    b.fillStyle = h; b.beginPath(); b.arc(cx, cy, r, 0, PI * 2); b.fill();
  }
  return [canvas, bump];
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
const matrix = new THREE.Matrix4();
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
  constructor(container, { onSelect = () => {}, onReady, onError } = {}) {
    this.container = container;
    this.callbacks = { onSelect, onReady, onError };
    this.options = { selected: 1, theme: 'light', palette: 'stone', reducedMotion: false, animate: true, lang: 'en', viewer: null };
    this.materials = new Map(); this.geometries = new Map(); this.textures = new Map();
    this.tokens = new Map(); this.stations = new Map(); this.tiles = []; this.highlights = new Map();
    this.animations = []; this.listeners = [];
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
    this.renderer.onDeviceLost = () => this.fail(new Error('The 3D graphics device was lost. Use the 2D board to continue.'));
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
    if (!amount) return;
    const stack = this.moneyFor(amount);
    stack.forEach((value, i) => { const note = this.noteStack(value, 1); note.position.set(POT.x + .5 + spread(.08), TOP + i * .004, POT.z + .45 + spread(.08)); note.rotation.y = PI / 4 + spread(.35); this.potGroup.add(note); });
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
  // How a sum is held: a few small notes for change, the rest in large ones.
  breakdown(cash) {
    const counts = Object.fromEntries(DENOMS.map(value => [value, 0]));
    let rest = Math.max(0, Math.round(cash));
    for (const [value, keep] of [[1, 5], [5, 5], [10, 5], [20, 6], [50, 2], [100, 2]]) { const take = Math.min(keep, Math.floor(rest / value)); counts[value] += take; rest -= take * value; }
    for (const value of DENOMS) { const take = Math.floor(rest / value); counts[value] += take; rest -= take * value; }
    return counts;
  }
  moneyFor(amount) {
    const notes = [];
    let rest = Math.round(amount);
    for (const value of DENOMS) while (rest >= value && notes.length < 7) { notes.push(value); rest -= value; }
    return notes.length ? notes : [1];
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

  tokenModel(kind, color) {
    const group = new THREE.Group();
    // Die-cast pewter pieces on an enamelled base in the player's colour.
    const metal = this.physical('#bfc0bd', { metalness: 1, roughness: .32 });
    const dark = this.physical('#45464a', { metalness: 1, roughness: .45 });
    const pale = this.physical('#e2e0d8', { metalness: 1, roughness: .16 });
    const enamel = this.physical(color, { roughness: .25, clearcoat: 1, clearcoatRoughness: .1 });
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
      const [face, bump] = diceFace(value);
      return new THREE.MeshPhysicalMaterial({ map: toTexture(face), bumpMap: toTexture(bump, false), bumpScale: 2.2, roughness: .28, clearcoat: .7, clearcoatRoughness: .15 });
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
  throwDice(values, origin, duration) {
    const steps = Math.max(2, Math.round(duration / 1000 * SIM_HZ)), dt = 1 / SIM_HZ, radius = DIE * .7, wall = 4.1;
    const obstacles = [...Object.values(DECKS).map(spec => ({ x: spec.x, z: spec.z, r: .95 })), ...[...this.tokens.values()].map(entry => ({ x: entry.mesh.position.x, z: entry.mesh.position.z, r: .2, entry }))];
    const aim = new THREE.Vector3(spread(1.2), 0, spread(1.2));
    const from = origin.clone().setY(0).normalize().multiplyScalar(4.2);
    const sideways = new THREE.Vector3(-from.z, 0, from.x).normalize();
    const bodies = values.map((value, index) => {
      const p = from.clone().addScaledVector(sideways, index ? .3 : -.3); p.y = 1.5;
      const v = aim.clone().sub(p).setY(0).normalize().multiplyScalar(6.2 + Math.random() * 1.4); v.y = 1.2;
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
  anchor(who) {
    if (who === null || who === undefined) return BANK.clone().add(new THREE.Vector3(0, .3, 0));
    if (who === 'pot') return POT.clone().add(new THREE.Vector3(.5, .05, .45));
    return this.stationAnchor(who);
  }

  ensureStation(player, index, count, viewer) {
    const seat = this.seat(index, count, viewer), place = `${index}:${count}:${viewer}`;
    let station = this.stations.get(player.id);
    if (!station || station.place !== place) {
      if (station) { this.clearGroup(station.group); station.group.removeFromParent(); }
      const group = new THREE.Group(); group.position.copy(seat);
      const toward = Math.abs(seat.x) > Math.abs(seat.z) + .01 ? new THREE.Vector3(-Math.sign(seat.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(seat.z) || -1);
      group.rotation.y = Math.atan2(toward.x, toward.z);
      this.pieces.add(group);
      const glow = new THREE.Mesh(this.geometry('unitPlane', () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: this.texture('glow', () => glowCanvas(true)), color: player.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.rotation.x = -PI / 2; glow.scale.set(7.4, 3.6, 1); glow.position.set(0, .006, -.1); glow.userData.ownMaterial = true; group.add(glow);
      const money = new THREE.Group(); money.position.set(0, 0, -.2); group.add(money);
      const deeds = new THREE.Group(); deeds.position.set(0, 0, .95); group.add(deeds);
      const plate = new THREE.Group(); plate.position.set(0, 0, -1.3); group.add(plate);
      station = { group, glow, money, deeds, plate, place, moneyKey: '', deedKey: '', plateKey: '' };
      this.stations.set(player.id, station);
    }
    return station;
  }
  setPlate(station, player) {
    const key = player.name + player.color + player.bankrupt;
    if (station.plateKey === key) return;
    station.plateKey = key; this.clearGroup(station.plate);
    const map = toTexture(plateCanvas(player));
    // A folded tent card: two leaning faces meeting at the top.
    for (const side of [-1, 1]) {
      const face = new THREE.Mesh(this.geometry('plate', () => new THREE.PlaneGeometry(1.9, .6)), new THREE.MeshStandardMaterial({ map, roughness: .7, side: THREE.DoubleSide, transparent: player.bankrupt, opacity: player.bankrupt ? .45 : 1 }));
      face.position.set(0, .28, side * .1); face.rotation.set(side * -.34, side > 0 ? 0 : PI, 0); face.castShadow = true; face.receiveShadow = true;
      face.userData.ownMaterial = true; face.userData.ownMap = side > 0; station.plate.add(face);
    }
  }
  setMoney(station, cash) {
    const key = String(cash);
    if (station.moneyKey === key) return;
    station.moneyKey = key; this.clearGroup(station.money);
    const counts = this.breakdown(cash), order = [...DENOMS].reverse();
    order.forEach((value, i) => {
      if (!counts[value]) return;
      const stack = this.noteStack(value, Math.min(counts[value], 40));
      stack.position.set((i - 3) * .92, 0, 0); stack.rotation.y = PI + spread(.04);
      station.money.add(stack);
    });
  }
  setDeeds(station, id) {
    const view = this.view, owned = Object.keys(view.owners).map(Number).filter(index => view.owners[index] === id).sort((a, b) => a - b);
    const cards = view.cards[id] || 0;
    const key = owned.map(index => index + (view.mortgaged[index] ? 'm' : '')).join() + '|' + cards;
    if (station.deedKey === key) return;
    station.deedKey = key; this.clearGroup(station.deeds);
    const total = owned.length + cards, gap = Math.min(.64, 6.6 / Math.max(1, total - 1));
    owned.forEach((index, order) => {
      const mortgaged = view.mortgaged[index];
      const map = this.texture(`deed:${index}:${mortgaged ? 'm' : ''}`, () => deedCanvas(BOARD[index], mortgaged));
      const card = this.sheet(station.deeds, DEED.w, DEED.h, map, [(order - (total - 1) / 2) * gap, .004 + order * .0015, 0], { roughness: .7 });
      card.rotation.z = PI + (order % 2 ? .025 : -.02);
      card.castShadow = true;
    });
    for (let i = 0; i < cards; i++) {
      const order = owned.length + i, deck = i % 2 ? 'community' : 'chance';
      this.sheet(station.deeds, DEED.h * .9, DEED.w * .9, this.texture('back:' + deck, () => cardBackCanvas(deck)), [(order - (total - 1) / 2) * gap, .006 + order * .0015, 0]);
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
      const style = player.token + ':' + player.color;
      let entry = this.tokens.get(player.id);
      if (!entry || entry.style !== style) {
        entry?.mesh.removeFromParent();
        entry = { mesh: this.tokenModel(player.token, player.color), style, moving: false };
        this.tokens.set(player.id, entry); this.pieces.add(entry.mesh);
      }
    }
    for (const [id, entry] of this.tokens) if (!live.has(id)) { entry.mesh.removeFromParent(); this.tokens.delete(id); }
    this.placeTokens();
    for (const square of BOARD) {
      if (!(square.index in view.owners)) continue;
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
      const station = this.ensureStation(player, index, players.length, viewer);
      this.setPlate(station, player);
      this.setMoney(station, view.cash[player.id] ?? player.cash);
      this.setDeeds(station, player.id);
      station.glow.material.opacity = view.turn === player.id ? .32 : 0;
    });
    for (const [id, station] of this.stations) if (!seated.has(id)) { this.clearGroup(station.group); station.group.removeFromParent(); this.stations.delete(id); }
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
    const { steps, total } = eventTimeline(state.events, '3d', false);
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
        let place;
        return {
          begin: () => { const seat = [...this.stations.entries()].find(([id]) => id === event.playerId)?.[1]; place = this.throwDice(event.dice, seat ? seat.group.position : new THREE.Vector3(0, 0, 8), duration); },
          tick: (progress, elapsed) => place?.(elapsed),
          finish: () => place?.(duration),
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
            else points = [start, ...event.path.map((index, i) => i === event.path.length - 1 ? this.tokenSpot(event.playerId) : pointAt(index))];
            this.placeTokens(event.playerId);
          },
          tick: progress => {
            const token = entry(); if (!token || points.length < 2) return;
            const mesh = token.mesh;
            if (event.jump) {
              mesh.position.lerpVectors(points[0], points[1], smooth(progress)); mesh.position.y = TOP + Math.sin(progress * PI) * 2.4;
              mesh.rotation.y += .25;
            } else {
              const moved = progress * (points.length - 1), step = Math.min(points.length - 2, Math.floor(moved)), local = moved - step;
              mesh.position.lerpVectors(points[step], points[step + 1], smooth(local)); mesh.position.y = TOP + Math.sin(local * PI) * .32;
              const dx = points[step + 1].x - points[step].x, dz = points[step + 1].z - points[step].z;
              if (Math.hypot(dx, dz) > .01) mesh.rotation.y = Math.atan2(dx, dz);
              mesh.rotation.z = Math.sin(local * PI * 2) * .06;
            }
            this.focusTarget.set(mesh.position.x * .7, 0, mesh.position.z * .7); this.focusZoomTarget = 1.45;
          },
          finish: () => { const token = entry(); if (!token) return; token.moving = false; token.mesh.rotation.z = 0; if (points.length) token.mesh.position.copy(points.at(-1)); },
        };
      }
      case 'land': case 'own': case 'rentFree': case 'unsold': case 'declined': case 'auction':
        return { begin: () => this.pulse(event.space ?? event.property, event.type === 'rentFree' ? '#9fd6a0' : '#ffd27a', Math.max(700, duration)) };
      case 'jail': case 'jailStay':
        return { begin: () => { if (event.type === 'jail') { view.jail[event.playerId] = true; view.positions[event.playerId] = 10; this.placeTokens(); } this.pulse(10, '#ff6a5a', 900); } };
      case 'release':
        return { begin: () => { view.jail[event.playerId] = false; this.placeTokens(); } };
      case 'card': return this.cardHandler(event);
      case 'pay': return this.payHandler(event);
      case 'buy': return this.deedFlight(event.playerId, event.property);
      case 'build': case 'sell':
        return { begin: () => { view.houses[event.property] = event.houses; this.rebuildBuildings(event.property, event.houses, event.type === 'build'); this.pulse(event.property, '#ffd27a', 700); } };
      case 'mortgage': case 'unmortgage':
        return { begin: () => { view.mortgaged[event.property] = event.type === 'mortgage'; this.syncAll(); this.pulse(event.property, event.type === 'mortgage' ? '#c9c2b4' : '#ffd27a', 700); } };
      case 'trade':
        return { begin: () => { for (const index of event.giveProperties) view.owners[index] = event.toId; for (const index of event.receiveProperties) view.owners[index] = event.fromId; this.syncAll(); } };
      case 'bankrupt': {
        const token = this.tokens.get(event.playerId);
        return { tick: progress => { if (token) { token.mesh.rotation.z = ease(progress) * PI / 2; token.mesh.position.y = TOP + Math.sin(progress * PI) * .2; } }, finish: () => { view.bankrupt[event.playerId] = true; } };
      }
      case 'turn': return { begin: () => { view.turn = event.playerId; for (const [id, station] of this.stations) station.glow.material.opacity = id === event.playerId ? .32 : 0; } };
      case 'win': return { begin: () => this.confetti() };
      default: return null;
    }
  }

  cardHandler(event) {
    const spec = DECKS[event.deck], keep = event.card.endsWith('-pass');
    let card, start, home, flat;
    const front = () => this.texture(`card:${event.card}:${this.options.lang}:${this.state?.settings?.salary}:${this.state?.settings?.doubleSalaryOnGo}`, () => cardCanvas(event.deck, event.card, this.options.lang, (this.state?.settings?.salary || 0) * (this.state?.settings?.doubleSalaryOnGo ? 2 : 1)));
    const show = new THREE.Vector3(), forward = new THREE.Vector3(), target = new THREE.Quaternion(), helper = new THREE.Object3D();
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
        start = new THREE.Vector3(spec.x, TOP + (deck.height || .1) + .01, spec.z);
        flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 4).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PI / 2));
        home = keep ? this.stationAnchor(event.playerId, new THREE.Vector3(2.6, .05, .95)) : start.clone();
        card.position.copy(start); card.quaternion.copy(flat);
      },
      tick: progress => {
        if (!card) return;
        // Lift, turn over toward the viewer, hold to read, then slide back under the deck (or to the holder).
        this.camera.getWorldDirection(forward);
        show.copy(this.camera.position).addScaledVector(forward, 7.2); show.y -= .35;
        helper.position.copy(show); helper.lookAt(this.camera.position); target.copy(helper.quaternion);
        if (progress < .12) { const t = ease(progress / .12); card.position.copy(start); card.position.y += t * .5; card.quaternion.copy(flat); }
        else if (progress < .32) { const t = smooth((progress - .12) / .2); card.position.lerpVectors(start.clone().setY(start.y + .5), show, t); card.quaternion.slerpQuaternions(flat, target, t); }
        else if (progress < .82) { card.position.copy(show); card.position.y += Math.sin((progress - .32) * 9) * .03; card.quaternion.copy(target); }
        else { const t = smooth((progress - .82) / .18); card.position.lerpVectors(show, home, t); card.position.y += Math.sin(t * PI) * .6; card.quaternion.slerpQuaternions(target, flat, t); }
      },
      finish: () => {
        if (card) { card.removeFromParent(); card.children[0].material.dispose(); }
        if (!keep) this.setDeck(event.deck, this.decks[event.deck].count + 1);
        else this.view.cards[event.playerId] = (this.view.cards[event.playerId] || 0) + 1;
        this.syncAll();
      },
    };
  }

  payHandler(event) {
    const isPlayer = who => who && who !== 'pot';
    let notes = [], from, to;
    return {
      begin: () => {
        from = this.anchor(event.from); to = this.anchor(event.to);
        if (isPlayer(event.from)) this.view.cash[event.from] -= event.amount;
        if (event.from === 'pot') this.view.pot -= event.amount;
        this.syncAll();
        notes = this.moneyFor(event.amount).map((value, i) => {
          const note = this.noteStack(value, 1); note.position.copy(from); note.rotation.y = spread(PI); note.userData.delay = i * .08; this.effects.add(note);
          return note;
        });
      },
      tick: progress => {
        const span = 1 - .08 * Math.max(0, notes.length - 1);
        notes.forEach(note => {
          const t = smooth(clamp((progress - note.userData.delay) / span, 0, 1));
          note.position.lerpVectors(from, to, t); note.position.y += Math.sin(t * PI) * 1.8 + t * .02;
          note.rotation.x = Math.sin(t * PI) * .5; note.rotation.y += .03;
        });
      },
      finish: () => {
        notes.forEach(note => note.removeFromParent());
        if (isPlayer(event.to)) this.view.cash[event.to] = (this.view.cash[event.to] || 0) + event.amount;
        if (event.to === 'pot') this.view.pot += event.amount;
        this.syncAll();
      },
    };
  }

  deedFlight(playerId, index) {
    let card, from, to;
    return {
      begin: () => {
        from = BANK.clone().add(new THREE.Vector3(0, .3, 0)); to = this.stationAnchor(playerId, new THREE.Vector3(0, .05, .95));
        card = this.sheet(this.effects, DEED.w * 1.4, DEED.h * 1.4, this.texture(`deed:${index}:`, () => deedCanvas(BOARD[index], false)), [0, 0, 0]);
        card.castShadow = true;
        this.pulse(index, '#ffd27a', 900);
      },
      tick: progress => { const t = smooth(progress); card.position.lerpVectors(from, to, t); card.position.y += Math.sin(t * PI) * 2.2; card.rotation.y = (1 - t) * PI * 2; },
      finish: () => { card?.removeFromParent(); this.view.owners[index] = playerId; this.syncAll(); },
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

  schedule(delay, duration, { begin, tick, finish } = {}) {
    const animation = { start: performance.now() + delay, duration, begin, tick, finish, begun: false };
    this.animations.push(animation);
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
      canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
    });
    listen(canvas, 'pointermove', event => {
      if (!this.pointer || event.pointerId !== this.pointer.id) return;
      const dx = event.clientX - this.pointer.x, dy = event.clientY - this.pointer.y;
      this.pointer.dragged ||= Math.hypot(event.clientX - this.pointer.initialX, event.clientY - this.pointer.initialY) > 5;
      if (this.pointer.dragged) { this.targetCamera.azimuth -= dx * .008; this.targetCamera.elevation = clamp(this.targetCamera.elevation + dy * .006, .42, 1.45); this.requestFrame(); }
      this.pointer.x = event.clientX; this.pointer.y = event.clientY;
    });
    const release = event => {
      if (!this.pointer || this.pointer.id !== event.pointerId) return;
      const select = !this.pointer.dragged && event.type === 'pointerup'; this.pointer = null; canvas.style.cursor = 'grab';
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (select) this.selectAt(event.clientX, event.clientY);
    };
    listen(canvas, 'pointerup', release); listen(canvas, 'pointercancel', release); listen(canvas, 'lostpointercapture', release);
    listen(canvas, 'wheel', event => { event.preventDefault(); this.zoom(clamp(-event.deltaY * .01, -2, 2)); }, { passive: false });
  }

  selectAt(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerVector.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointerVector, this.camera);
    const hit = this.raycaster.intersectObjects(this.tiles.map(tile => tile.hit), false)[0];
    if (hit) this.callbacks.onSelect(hit.object.userData.space);
  }
  zoom(delta) { if (this.ready && !this.failed) { this.targetCamera.zoom = clamp(this.targetCamera.zoom * Math.exp(delta * .13), .7, 2.6); this.requestFrame(); } }
  rotate(delta) { if (this.ready && !this.failed) { this.targetCamera.azimuth += delta; this.requestFrame(); } }
  resetCamera() { if (this.ready && !this.failed) { this.targetCamera = { azimuth: 0, elevation: .9, zoom: 1 }; this.requestFrame(); } }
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
    const { azimuth, elevation, zoom } = this.cameraState;
    const distance = 31 / Math.min(1.2, this.camera.aspect) / zoom / this.focusZoom;
    this.camera.position.set(Math.sin(azimuth) * Math.cos(elevation) * distance, Math.sin(elevation) * distance, Math.cos(azimuth) * Math.cos(elevation) * distance).add(this.focus);
    this.camera.lookAt(this.focus);
    const now = performance.now(), finished = [];
    for (const animation of this.animations) {
      if (now < animation.start) continue;
      if (!animation.begun) { animation.begun = true; animation.begin?.(); }
      const elapsed = now - animation.start, progress = animation.duration ? clamp(elapsed / animation.duration, 0, 1) : 1;
      animation.tick?.(progress, elapsed);
      if (progress >= 1) finished.push(animation);
    }
    for (const animation of finished) { this.animations.splice(this.animations.indexOf(animation), 1); animation.finish?.(); }
    try {
      if (this.pipeline) this.pipeline.render(); else this.renderer.render(this.scene, this.camera);
    } catch (error) {
      if (this.pipeline) { console.warn('Post-processing failed; rendering directly.', error); this.pipeline = null; } else return this.fail(error);
    }
    if (this.animations.length || moving) this.requestFrame();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true; cancelAnimationFrame(this.frame); this.frame = 0;
    this.observer?.disconnect(); this.listeners.forEach(remove => remove());
    this.animations = [];
    this.scene?.traverse(object => { if (object.userData.ownGeometry) object.geometry?.dispose(); if (object.userData.ownMaterial) object.material?.dispose(); });
    this.geometries.forEach(geometry => geometry.dispose()); this.materials.forEach(material => material.dispose()); this.textures.forEach(texture => texture.dispose());
    this.envTarget?.dispose();
    try { this.renderer?.dispose(); } catch {}
    this.renderer?.domElement.remove();
    this.tokens.clear(); this.stations.clear();
  }
}
