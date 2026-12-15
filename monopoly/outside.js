import * as THREE from 'three/webgpu';
import { model, modelMeshes } from './models.js?v=20261213-24';

// The view from the windows of the table scenery, built in 3D: the Bosphorus seen from the European shore, the
// Asian shore across the water (Üsküdar's hills, its houses and mosques, the Maiden's Tower, the television tower
// on Çamlıca), the bridge to the north, ferries crossing, gulls, clouds, and the sun or the moon on the water.
//
// Distances are squeezed: the far shore stands about 4,600 units (180 m) out instead of 1.5 km, and everything
// there is scaled down to match, so it looks right from the room while staying inside the camera's range.
// Nothing out here is lit by the room's lamps: every material is unlit, with its shading baked into vertex colours
// and its distance haze baked into its colour, so it reads the same in WebGPU and WebGL 2. The shore, its
// buildings and the landmarks are drawn twice, the second time upside down under a half-clear sea, which is
// their reflection. The houses, trees and landmarks are the city's Blender models (city.glb) once they have
// arrived; until then plain boxes stand in for the houses, and the landmarks wait.
//
// buildOutside() returns update(dt, time, lively), called every frame (it turns the sun, moon and clouds to the
// camera, and when lively, moves the water, boats, gulls and clouds), and rebuild() for when the models arrive.
// plain (a setting, for slower devices) keeps only the sky and the open sea: no shore, houses, landmarks, bridge,
// boats or gulls, and nothing reflected.

const PI = Math.PI;
const WATER = -300; // sea level, 11 m below the room's floor
const SKY = 11000; // radius of the sky dome; the camera's far plane must reach past it
const HAZE = 12000; // distance at which the haze has taken two thirds of a colour
const EYE = new THREE.Vector3(0, 20, 0); // a typical eye in the room, for baking haze and shading

const LOOKS = {
  day: {
    zenith: '#3f7cc9', horizon: '#c9dcea', below: '#6f97ae', haze: '#bdd0de', glow: '#fff0cf',
    near: '#123f5a', far: '#7fa3b8', ripples: .3, seaOpacity: .86,
    green: '#4f7243', scrub: '#7d7f55', town: '#c4ad8c', beach: '#c8b894', shade: 1,
    walls: ['#eadbc0', '#ddb894', '#f1e8d8', '#cc9472', '#e6cc9f', '#bcc6cc', '#d8c3b0', '#efd9b4'],
    roofs: ['#a8553a', '#b9653f', '#934b36', '#a06048'], glass: '#46566a', leaf: ['#3f5f37', '#4f6e3f', '#2f4c2f'], trunk: '#5a4632',
    stone: '#e9e1d2', lead: '#8f979c', gold: '#d6b25c', sun: '#fff4dc', cloud: '#ffffff', cloudShade: '#c9d3dd',
  },
  night: {
    zenith: '#03081a', horizon: '#1d2a49', below: '#0b1426', haze: '#16223d', glow: '#4a3d5e',
    near: '#040b18', far: '#16223b', ripples: .1, seaOpacity: .84,
    green: '#0c1626', scrub: '#111a2b', town: '#151c2d', beach: '#1a2233', shade: .55,
    walls: ['#1b2333', '#1e2535', '#182030', '#222838'],
    roofs: ['#161b27', '#1a1e2a'], glass: '#0d1320', leaf: ['#0a1320', '#0c1522'], trunk: '#0b0f17',
    stone: '#e8d3a8', lead: '#5b5a62', gold: '#f2cf7a', sun: '#e9eef8', cloud: '#2b3550', cloudShade: '#161d31',
  },
};

// A repeatable stream of random numbers, so the view is the same on every visit.
function seeded(seed) {
  return () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The Asian shore's waterline (z for an x) and the European shore's (x for a z), and the height of the land.
const asianShore = x => -4600 + 320 * Math.sin(x / 950) + 140 * Math.sin(x / 380 + 1) + 90 * Math.sin(x / 170 + 2);
const europeanShore = z => -1850 + (z + 800) * .36 + 70 * Math.sin(z / 300);
function asianHeight(x, inland) {
  const rise = 320 * (1 - Math.exp(-inland / 1100)) + 70 * Math.sin(x / 610 + inland / 900) + 45 * Math.sin(x / 230 - inland / 340);
  const camlica = 210 * Math.exp(-((x - 450) ** 2 + (inland - 1500) ** 2) / 900 ** 2);
  return Math.max(0, rise + camlica) * smooth(-3150, -2350, x) * smooth(0, 70, inland);
}
const europeanHeight = (z, inland) => Math.max(0, 380 * (1 - Math.exp(-inland / 800)) + 60 * Math.sin(z / 520 + inland / 700)) * smooth(0, 60, inland);

// Canvas pictures for the water, the glitter, the clouds and the wakes.
function canvas(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return c; }
function ripplesCanvas(seed) {
  const rng = seeded(seed);
  return canvas(512, (c, s) => {
    for (let i = 0; i < 900; i++) {
      const x = rng() * s, y = rng() * s, w = 6 + rng() * 26, h = 1 + rng() * 2.2, a = .25 + rng() * .6;
      c.fillStyle = `rgba(255,255,255,${a})`;
      for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) { c.beginPath(); c.ellipse(x + dx, y + dy, w / 2, h / 2, 0, 0, PI * 2); c.fill(); }
    }
  });
}
function sparkleCanvas() {
  const rng = seeded(77);
  return canvas(256, (c, s) => {
    for (let i = 0; i < 700; i++) {
      const x = rng() * s, y = rng() * s, r = .6 + rng() * 2.4;
      c.fillStyle = `rgba(255,255,255,${.35 + rng() * .65})`;
      for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) { c.beginPath(); c.ellipse(x + dx, y + dy, r * 3, r * .55, 0, 0, PI * 2); c.fill(); }
    }
  });
}
function cloudCanvas(seed) {
  const rng = seeded(seed);
  return canvas(512, (c, s) => {
    // Soft puffs along a flat base: white on top, a little grey underneath.
    for (let i = 0; i < 46; i++) {
      const x = s * (.14 + rng() * .72), base = s * .64, lift = Math.sin((x / s - .14) / .72 * PI);
      const y = base - rng() * s * .26 * lift, r = s * (.05 + rng() * .1) * (.6 + lift * .6);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(.6, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, PI * 2); c.fill();
    }
    const fade = c.createLinearGradient(0, s * .45, 0, s * .8);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(60,70,85,.45)');
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = fade; c.fillRect(0, 0, s, s);
  });
}
function discCanvas() {
  return canvas(256, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.16, 'rgba(255,255,255,1)'); g.addColorStop(.2, 'rgba(255,255,255,.55)');
    g.addColorStop(.45, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
  });
}
function wakeCanvas() {
  return canvas(256, (c, s) => {
    c.strokeStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 18; i++) { c.lineWidth = 2 + i % 3; c.globalAlpha = 1 - i / 18; c.beginPath(); c.moveTo(s / 2 - 6, i * 14); c.lineTo(s / 2 - 10 - i * 6, i * 14 + 10); c.moveTo(s / 2 + 6, i * 14); c.lineTo(s / 2 + 10 + i * 6, i * 14 + 10); c.stroke(); }
    c.globalAlpha = .6; const g = c.createLinearGradient(0, 0, 0, s); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(s / 2 - 7, 0, 14, s);
  });
}

export function buildOutside(table, parent, { night = false, plain = false } = {}) {
  const look = LOOKS[night ? 'night' : 'day'];
  const root = new THREE.Group(); root.name = 'Outside'; parent.add(root);
  const color = value => new THREE.Color(value);
  const hazeColor = color(look.haze);
  // A colour as seen from the room at a distance: the farther off, the more of the haze it takes.
  const hazed = (value, distance, out = new THREE.Color()) => out.set(value).lerp(hazeColor, 1 - Math.exp(-distance / HAZE));
  let ferries = [], gulls = [], clouds = [], faces = [], scrolls = [], streaks = [], beacons = [], cables = [];
  const textures = [];
  const texture = (draw, repeat) => { const t = new THREE.CanvasTexture(draw); t.colorSpace = THREE.SRGBColorSpace; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } t.anisotropy = 8; textures.push(t); return t; };

  function populate() {
    const world = new THREE.Group(), mirror = new THREE.Group();
    // The reflection: the same things again, upside down about the sea's surface, seen through the water.
    mirror.scale.y = -1; mirror.position.y = 2 * WATER;
    root.add(world, mirror);
    // Everything made here is freed with the room (scene.js clearGroup) or by rebuild().
    const own = mesh => { mesh.userData.ownGeometry = true; mesh.userData.ownMaterial = true; mesh.userData.ownMap = Boolean(mesh.material?.map); mesh.castShadow = mesh.receiveShadow = false; mesh.frustumCulled = false; return mesh; };
    const unlit = (options = {}) => new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, side: THREE.DoubleSide, ...options });
    const add = (object, reflect = true) => { world.add(object); if (!reflect) return null; const copy = object.clone(); mirror.add(copy); return copy; };
    const rng = seeded(1453);

    // The sky: a dome shaded from the zenith down to a hazy horizon, warmer toward the sun or the moon.
    const sunDirection = new THREE.Vector3(night ? -.32 : .42, night ? .25 : .17, -1).normalize();
    {
      const geometry = new THREE.SphereGeometry(SKY, 48, 24), position = geometry.attributes.position, colors = [];
      const zenith = color(look.zenith), horizon = color(look.horizon), below = color(look.below), glow = color(look.glow), c = new THREE.Color(), v = new THREE.Vector3();
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).normalize();
        if (v.y >= 0) c.copy(horizon).lerp(zenith, Math.pow(v.y, .55)); else c.copy(horizon).lerp(below, Math.min(1, -v.y * 6));
        c.lerp(glow, Math.pow(Math.max(0, v.dot(sunDirection)), 6) * (night ? .5 : .75));
        colors.push(c.r, c.g, c.b);
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const sky = own(new THREE.Mesh(geometry, unlit({ vertexColors: true, side: THREE.BackSide, depthWrite: false })));
      sky.renderOrder = -10; add(sky, false);
    }
    // The sun (or the moon) with its glow, and at night the stars.
    {
      const disc = own(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), unlit({ map: texture(discCanvas()), color: look.sun, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      const far = SKY * .92; disc.position.copy(sunDirection).multiplyScalar(far); disc.scale.setScalar(far * (night ? .085 : .16)); disc.renderOrder = -9;
      add(disc, false); faces.push(disc);
      if (night) {
        const count = 1400, stars = own(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), unlit({ color: '#ffffff' }), count)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
        for (let i = 0; i < count; i++) {
          const y = .04 + Math.pow(rng(), .7) * .96, a = rng() * PI * 2, r = Math.sqrt(1 - y * y);
          p.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(SKY * .95); s.setScalar(10 + rng() * 16);
          stars.setMatrixAt(i, m.compose(p, q, s)); stars.setColorAt(i, c.setHSL(.6 - rng() * .5, .3, .55 + rng() * .45).multiplyScalar(.4 + .6 * Math.min(1, y * 3)));
        }
        stars.renderOrder = -9; add(stars, false);
      }
    }
    // Clouds: soft sheets far off, turned to the camera, drifting along the horizon.
    for (let i = 0; i < 11; i++) {
      const tex = texture(cloudCanvas(31 + i)), distance = 6500 + rng() * 3200, a = -PI / 2 + (rng() - .5) * 2.4;
      const cloud = own(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), unlit({ map: tex, color: i % 3 ? look.cloud : look.cloudShade, transparent: true, depthWrite: false, opacity: night ? .45 : .9 })));
      const width = 1500 + rng() * 2600; cloud.scale.set(width, width * .55, 1);
      cloud.position.set(Math.cos(a) * distance, 500 + rng() * 1900, Math.sin(a) * distance); cloud.renderOrder = -8;
      add(cloud, false); faces.push(cloud); clouds.push({ cloud, speed: 6 + rng() * 10, distance });
    }

    // The sea: a plane from under the windows to the horizon, darker close by and paler far off, half clear so the
    // reflection shows through; over it two layers of small waves drift in different directions.
    {
      const geometry = new THREE.PlaneGeometry(26000, 11000, 1, 40); geometry.rotateX(-PI / 2); geometry.translate(0, WATER, -5300);
      const position = geometry.attributes.position, colors = [], near = color(look.near), farColor = color(look.far), c = new THREE.Color();
      for (let i = 0; i < position.count; i++) { const d = -position.getZ(i); c.copy(near).lerp(farColor, Math.pow(Math.min(1, Math.max(0, d - 300) / 9500), .55)); colors.push(c.r, c.g, c.b); }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const sea = own(new THREE.Mesh(geometry, unlit({ vertexColors: true, transparent: true, opacity: look.seaOpacity, depthWrite: false })));
      sea.renderOrder = 1; add(sea, false);
      for (const [seed, repeat, speed, size] of [[5, [36, 16], [.003, .008], 1], [9, [95, 44], [-.006, .016], .7]]) {
        const tex = texture(ripplesCanvas(seed), repeat);
        const layer = own(new THREE.Mesh(new THREE.PlaneGeometry(26000 * size, 11000 * size), unlit({ map: tex, color: night ? '#9fb3d6' : '#ffffff', transparent: true, opacity: look.ripples, depthWrite: false, blending: THREE.AdditiveBlending })));
        layer.rotation.x = -PI / 2; layer.position.set(0, WATER + 1 + size, -5300 * size); layer.renderOrder = 2; add(layer, false);
        scrolls.push({ tex, speed });
      }
    }
    // The path of the sun or the moon on the water: sparkles laid out from the room toward the light.
    const sparkles = texture(sparkleCanvas(), [3, 1]); scrolls.push({ tex: sparkles, speed: [0, -.05] });
    const path = (width, length, peak, brightness, tint) => {
      const geometry = new THREE.BufferGeometry(), rows = 24, points = [], colors = [], uvs = [], index = [], c = new THREE.Color();
      for (let r = 0; r <= rows; r++) {
        const t = r / rows, w = width * (.25 + t * 1.6), fall = Math.exp(-(((t - peak) / .3) ** 2)) * smooth(0, .12, t) * (1 - smooth(.8, 1, t));
        c.set(tint).multiplyScalar(brightness * fall);
        points.push(-w / 2, 0, -t * length, w / 2, 0, -t * length); colors.push(c.r, c.g, c.b, c.r, c.g, c.b); uvs.push(0, t * 30, 1, t * 30);
        if (r) index.push(r * 2 - 2, r * 2, r * 2 - 1, r * 2 - 1, r * 2, r * 2 + 1);
      }
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geometry.setIndex(index);
      const mesh = own(new THREE.Mesh(geometry, unlit({ map: sparkles, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      mesh.userData.ownMap = false; mesh.renderOrder = 3; add(mesh, false);
      return mesh;
    };
    const glitter = path(night ? 420 : 900, 1, .4, night ? .9 : 1.4, night ? '#dfe7ff' : '#fff0c8');
    streaks.push({ mesh: glitter, direction: sunDirection, sun: true });
    if (plain) return;

    // Land: each shore is a grid laid out from its waterline inland, coloured by height and by how built up it is,
    // with its shading and haze baked in.
    const light = new THREE.Vector3(.35, .85, .4).normalize();
    const land = (columns, rows, at) => {
      const geometry = new THREE.PlaneGeometry(1, 1, columns, rows), position = geometry.attributes.position, uv = geometry.attributes.uv;
      for (let i = 0; i < position.count; i++) { const [x, y, z] = at(uv.getX(i), 1 - uv.getY(i)); position.setXYZ(i, x, y, z); }
      geometry.computeVertexNormals();
      const normal = geometry.attributes.normal, colors = [], c = new THREE.Color(), base = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
      const green = color(look.green), scrub = color(look.scrub), town = color(look.town), beach = color(look.beach);
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i); n.fromBufferAttribute(normal, i); if (n.y < 0) n.negate();
        const height = p.y - WATER, built = Math.exp(-height / 320);
        base.copy(green).lerp(scrub, .5 + .5 * Math.sin(p.x / 140 + p.z / 210)).lerp(town, built * .75);
        if (height < 14) base.lerp(beach, 1 - height / 14);
        const shade = night ? look.shade : .62 + .45 * Math.max(0, n.dot(light));
        hazed(c.copy(base).multiplyScalar(shade), p.distanceTo(EYE), c); colors.push(c.r, c.g, c.b);
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      add(own(new THREE.Mesh(geometry, unlit({ vertexColors: true }))));
    };
    land(180, 46, (u, v) => { const x = -3150 + u * 12000, inland = Math.pow(v, 1.6) * 5200; return [x, WATER + asianHeight(x, inland), asianShore(x) - inland]; });
    land(120, 40, (u, v) => { const z = -250 - u * 9200, inland = Math.pow(v, 1.6) * 6000; return [europeanShore(z) - inland, WATER + europeanHeight(z, inland), z]; });

    // Houses and trees: the city's models (or boxes), one instanced mesh per part, a colour per house.
    const spots = [];
    const ground = (x, z) => {
      const inAsia = z < asianShore(x) - 25 && x > -3100 && x < 8800, inEurope = x < europeanShore(z) - 25;
      if (inAsia) return WATER + asianHeight(x, asianShore(x) - z);
      if (inEurope) return WATER + europeanHeight(z, europeanShore(z) - x);
      return null;
    };
    const kit = (names, fallback) => { for (const name of names) { const parts = modelMeshes(name); if (parts.length) return parts; } return fallback(); };
    const boxKit = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, .5, 0); const m = new THREE.MeshBasicMaterial(); m.name = 'CityWall'; return [{ geometry: g, material: m, name: 'box' }]; };
    const roofKit = () => { const g = new THREE.ConeGeometry(.74, .55, 4); g.rotateY(PI / 4); g.translate(0, .275, 0); const m = new THREE.MeshBasicMaterial(); m.name = 'CityRoof'; return [{ geometry: g, material: m, name: 'roof' }]; };
    const treeKit = () => { const g = new THREE.ConeGeometry(.4, 1, 6); g.translate(0, .5, 0); const m = new THREE.MeshBasicMaterial(); m.name = 'CityLeaf'; return [{ geometry: g, material: m, name: 'tree' }]; };
    // A shaded copy of a part's geometry: lighter on top and on the sunny side, as a colour per vertex.
    const shadedGeometry = geometry => {
      const g = geometry.clone(), normal = g.attributes.normal, colors = [], n = new THREE.Vector3();
      for (let i = 0; i < g.attributes.position.count; i++) { n.fromBufferAttribute(normal, i); const s = night ? 1 : Math.min(1.08, .58 + .5 * Math.max(0, n.dot(light)) + .08 * n.y); colors.push(s, s, s); }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); return g;
    };
    const instanced = (parts, list, paint) => {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
      for (const part of parts) {
        const mesh = own(new THREE.InstancedMesh(shadedGeometry(part.geometry), unlit({ vertexColors: true }), list.length));
        list.forEach((item, i) => { p.set(item.x, item.y, item.z); s.set(...item.size); mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(e.set(0, item.turn, 0)), s)); mesh.setColorAt(i, hazed(paint(part.material.name, item, c), item.distance, c)); });
        add(mesh);
      }
    };
    const pick = list => list[Math.floor(rng() * list.length)];
    const keepClear = [[1500, -3800, 260], [-2380, -2600, 260], [-2300, -4700, 300], [900, -4520, 240], [1950, -4700, 200], [450, -6100, 260]];
    const houses = [];
    for (let tries = 0; houses.length < 7000 && tries < 90000; tries++) {
      const x = -4500 + rng() * 12500, z = -300 - rng() * 9000, y = ground(x, z);
      if (y === null || y > WATER + 360 || keepClear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
      const shore = z < asianShore(x) ? asianShore(x) - z : europeanShore(z) - x, dense = Math.exp(-shore / 900);
      if (rng() > .45 + dense * .7) continue;
      const w = 15 + rng() * 17, d = 14 + rng() * 15, h = (13 + rng() * 18) * (1 + dense * rng() * 1.5);
      const distance = Math.hypot(x - EYE.x, y - EYE.y, z - EYE.z);
      houses.push({ x, y: y - 3, z, size: [w, h, d], roof: [w * 1.06, Math.min(w, d) * .38, d * 1.06], turn: Math.atan2(x, -z) + (rng() - .5) * .5, distance, wall: pick(look.walls), roofColor: pick(look.roofs), lit: rng() < .38, warm: rng() });
    }
    const paintHouse = (name, item, c) => {
      if (name === 'CityWindow') return night ? (item.lit ? c.setHSL(.1 + item.warm * .04, .9, .58 + item.warm * .2) : c.set('#0b111c')) : c.set(look.glass);
      if (name === 'CityDoor') return c.set(night ? '#0b0f18' : '#5b4636');
      if (name === 'CityStone') return c.set(look.stone).multiplyScalar(night ? .2 : 1);
      if (name === 'CityRoof') return c.set(item.roofColor);
      return c.set(item.wall);
    };
    const wallKits = ['CityWalls_A', 'CityWalls_B', 'CityWalls_C'];
    wallKits.forEach((name, k) => instanced(kit([name], boxKit), houses.filter((_, i) => i % 3 === k), paintHouse));
    ['CityRoof_Gable', 'CityRoof_Hip'].forEach((name, k) => instanced(kit([name], roofKit), houses.filter((_, i) => i % 2 === k).map(h => ({ ...h, y: h.y + h.size[1], size: h.roof })), paintHouse));
    const trees = [];
    for (let tries = 0; trees.length < 2200 && tries < 40000; tries++) {
      const camlica = tries % 3 === 0, x = camlica ? 450 + (rng() - .5) * 1800 : -6000 + rng() * 15000, z = camlica ? -6100 + (rng() - .5) * 1400 : -300 - rng() * 9000, y = ground(x, z);
      if (y === null || keepClear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * .7)) continue;
      const s = 13 + rng() * 15, distance = Math.hypot(x - EYE.x, y - EYE.y, z - EYE.z);
      trees.push({ x, y: y - 2, z, size: [s, s * (1.1 + rng() * .8), s], turn: rng() * PI * 2, distance, leaf: pick(look.leaf), cypress: rng() < .4 });
    }
    const paintTree = (name, item, c) => c.set(name === 'CityTrunk' ? look.trunk : item.leaf);
    instanced(kit(['Cypress'], treeKit), trees.filter(t => t.cypress).map(t => ({ ...t, size: [t.size[0] * .5, t.size[1] * 1.3, t.size[2] * .5] })), paintTree);
    instanced(kit(['RoundTree'], treeKit), trees.filter(t => !t.cypress), paintTree);

    // At night: street lights along both waterfronts, and their light on the water.
    if (night) {
      const lamps = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
      for (let x = -3000; x < 9000; x += 55 + rng() * 40) lamps.push([x, WATER + 9, asianShore(x) - 18]);
      for (let z = -500; z > -9000; z -= 55 + rng() * 40) lamps.push([europeanShore(z) - 18, WATER + 9, z]);
      const dots = own(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), unlit({ color: '#ffffff' }), lamps.length));
      lamps.forEach(([x, y, z], i) => { const size = 5 + Math.hypot(x, z) / 900; dots.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(size, size, size))); dots.setColorAt(i, c.set(i % 7 ? '#ffb25e' : '#fff2d6')); });
      add(dots);
      for (const [x, , z] of lamps.filter((_, i) => i % 4 === 0)) streaks.push({ mesh: path(26, 1, .5, .55, '#ffb25e'), at: new THREE.Vector3(x, WATER, z), length: 260 });
    }

    // Landmarks, if the city's models have arrived: each placed and scaled, its materials replaced by flat colours.
    const place = (name, at, scale, turn, paint) => {
      const made = model(name, (materialName, node) => {
        const distance = at.distanceTo(EYE), value = paint(materialName, node);
        const material = unlit({ color: hazed(value, distance) });
        if (materialName === 'BridgeCable') cables.push(material);
        if (materialName === 'BroadcastGlow') beacons.push(material);
        return material;
      }, false);
      if (!made) return null;
      made.position.copy(at); made.rotation.y = turn; made.scale.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
      made.traverse(node => { if (node.isMesh) { node.userData.ownMaterial = true; node.frustumCulled = false; node.geometry = shadedGeometry(node.geometry); node.userData.ownGeometry = true; node.material.vertexColors = true; } });
      const copy = add(made); return { made, copy };
    };
    const floodlit = (name, fallback) => night ? ({ CityDoor: '#3a2c22', CityStone: '#e8cf9f', CitySand: '#e9cf9a', CityWhite: '#f6ead2', CityLead: '#6c6a70', CityGold: '#ffd77a', CityWindow: '#ffcf7a', CityLamp: '#fff1c9', CityRedRoof: '#b85a3e', CitySlate: '#5d6170' }[name] ?? fallback) : ({ CityStone: look.stone, CitySand: '#d9c39a', CityWhite: '#f4f0e8', CityLead: look.lead, CityGold: look.gold, CityWindow: look.glass, CityLamp: '#f6e2b8', CityRedRoof: '#b25a3f', CitySlate: '#6b7280', CityDoor: '#5b4636' }[name] ?? fallback);
    const groundAt = (x, z) => ground(x, z) ?? WATER;
    // The Maiden's Tower on its rock off Üsküdar.
    place('Maiden', new THREE.Vector3(1500, WATER - 2, -3800), 160, -.4, name => floodlit(name, '#ddd'));
    if (night) streaks.push({ mesh: path(60, 1, .5, 1.1, '#ffe6b5'), at: new THREE.Vector3(1500, WATER, -3800), length: 900 });
    // Üsküdar's mosques by the water and on the hills, each with its minarets (the models are in 100 m units; a
    // minaret's spot is in its mosque's units, its size a share of the mosque's).
    const turn = PI / 2.6;
    for (const [kind, x, z, s, minarets, size] of [['Mosque_Grand', 900, -4560, 150, [[-.33, .33], [.33, .33]], 1], ['Mosque_Small', 1950, -4740, 230, [[-.14, .16], [.14, .16]], .55], ['Mosque_Grand', -700, -5600, 160, [[-.33, .33], [.33, .33], [-.33, .8], [.33, .8]], 1], ['Mosque_Small', 3300, -5500, 240, [[-.14, .16], [.14, .16]], .55]]) {
      const y = groundAt(x, z) - 4, at = new THREE.Vector3(x, y, z);
      if (!place(kind, at, s, turn, name => floodlit(name, '#ccc'))) continue;
      for (const [mx, mz] of minarets) place('Minaret', new THREE.Vector3(x + (mx * Math.cos(turn) + mz * Math.sin(turn)) * s, y, z + (mz * Math.cos(turn) - mx * Math.sin(turn)) * s), s * size, turn, name => floodlit(name, '#ccc'));
    }
    // The television tower on Çamlıca hill, its beacon blinking at night.
    { const x = 450, z = -6150; place('Broadcast', new THREE.Vector3(x, groundAt(x, z) - 6, z), [110, 120, 110], 0, name => name === 'BroadcastGlow' ? (night ? '#ff4a4a' : '#f2f2f2') : floodlit(name, '#eee')); }
    // The bridge, from the European shore to the Asian, its cables lit in slowly changing colours after dark.
    {
      const from = new THREE.Vector3(europeanShore(-2600) - 70, WATER, -2600), to = new THREE.Vector3(-2300, WATER, asianShore(-2300) - 40);
      const length = from.distanceTo(to), turn = Math.atan2(-(to.z - from.z), to.x - from.x);
      // The board's model of it runs along +x from its European end, its real length in 100 m units: stretched
      // here from shore to shore, a little taller and wider than true so it reads from the window.
      const made = place('Bridge_July15', from.clone(), [1, 150, 80], turn, name => name === 'BridgeCable' ? (night ? '#ff5fa2' : '#d8dde2') : name === 'BridgeSteel' ? (night ? '#8e98aa' : '#dfe3e6') : name === 'Tarmac' ? '#3b3f46' : name === 'CityLamp' ? (night ? '#fff2c9' : '#d9d2c4') : name === 'CityConcrete' ? (night ? '#2a2e38' : '#a9a49a') : floodlit(name, '#ccc'));
      if (made) {
        let span = 0;
        made.made.traverse(node => { if (node.isMesh) { node.geometry.computeBoundingBox(); span = Math.max(span, node.geometry.boundingBox.max.x); } });
        for (const object of [made.made, made.copy]) if (object && span) object.scale.x = length / span;
      } else {
        // Two towers, a deck and the main cables, drawn plainly until the model arrives.
        const steel = unlit({ color: hazed(night ? '#8e98aa' : '#dfe3e6', length * 2) }), cable = unlit({ color: hazed(night ? '#ff5fa2' : '#d8dde2', length * 2) }); cables.push(cable);
        const dir = to.clone().sub(from).normalize(), towerAt = [from.clone().addScaledVector(dir, length * .2), from.clone().addScaledVector(dir, length * .8)];
        const deck = own(new THREE.Mesh(new THREE.BoxGeometry(length, 10, 40), steel)); deck.position.copy(from).add(to).multiplyScalar(.5); deck.position.y = WATER + 95; deck.rotation.y = turn; add(deck);
        for (const t of towerAt) { const tower = own(new THREE.Mesh(new THREE.BoxGeometry(18, 430, 18), steel)); tower.position.set(t.x, WATER + 215, t.z); add(tower); }
        const curve = new THREE.CatmullRomCurve3([from.clone().setY(WATER + 100), towerAt[0].clone().setY(WATER + 430), from.clone().add(to).multiplyScalar(.5).setY(WATER + 140), towerAt[1].clone().setY(WATER + 430), to.clone().setY(WATER + 100)]);
        add(own(new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 3, 4), cable)));
      }
      if (night) for (let k = .1; k < .95; k += .14) { const p = from.clone().lerp(to, k); streaks.push({ mesh: path(40, 1, .5, .55, '#ff8fc0'), at: p, length: 700, cable: true }); }
    }

    // Ferries crossing between the shores, each with its wake.
    const wakeTexture = texture(wakeCanvas());
    for (const [x0, z0, x1, z1, phase, speed] of [[-1500, -1500, 900, -4300, .1, 16], [2600, -1300, 1800, -4500, .55, 14], [-600, -3300, 4200, -2600, .3, 18], [3600, -3900, -1200, -2200, .8, 13]]) {
      const made = model('CityFerry', name => unlit({ color: night ? { CityWindow: '#ffd27e', FerryHull: '#1b2230', FerryNavy: '#141a28', FerryCream: '#3b3f4a', FerryFunnel: '#2c2f38' }[name] ?? '#222' : { CityWindow: '#3b4a5c', FerryHull: '#f3f0e8', FerryNavy: '#253a5e', FerryCream: '#efe6cf', FerryFunnel: '#e8e2d2' }[name] ?? '#ddd' }), false);
      const boat = made || own(new THREE.Mesh(new THREE.BoxGeometry(.2, .14, .56), unlit({ color: night ? '#2a3140' : '#f3f0e8' })));
      if (made) made.traverse(node => { if (node.isMesh) { node.userData.ownMaterial = true; node.frustumCulled = false; } });
      boat.scale.setScalar(made ? 120 : 150); world.add(boat); const copy = boat.clone(); mirror.add(copy);
      const wake = own(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), unlit({ map: wakeTexture, transparent: true, opacity: night ? .2 : .55, depthWrite: false, blending: THREE.AdditiveBlending })));
      wake.rotation.x = -PI / 2; wake.renderOrder = 2; world.add(wake);
      ferries.push({ boat, copy, wake, from: new THREE.Vector3(x0, WATER, z0), to: new THREE.Vector3(x1, WATER, z1), t: phase, speed });
    }
    // Gulls by day: a few wheel past the windows, close enough to see their wings beat.
    if (!night) {
      const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1.2, 0, 0, 1.6, 9, .4, 0, 0, 0, -1.2, 9, .4, 0, 11, -.8, -1.5], 3)); wing.computeVertexNormals();
      const white = unlit({ color: '#f4f4f0' }), grey = unlit({ color: '#9aa2aa' }), body = new THREE.SphereGeometry(1, 8, 6);
      for (let i = 0; i < 7; i++) {
        const gull = new THREE.Group(), trunk = new THREE.Mesh(body, white); trunk.scale.set(1.1, 1, 4); gull.add(trunk);
        const left = new THREE.Mesh(wing, grey), right = new THREE.Mesh(wing, grey); right.scale.x = -1; gull.add(left, right);
        gull.traverse(node => { node.frustumCulled = false; node.userData.ownGeometry = node.userData.ownMaterial = true; });
        world.add(gull);
        gulls.push({ gull, left, right, cx: -500 + rng() * 1000, cz: -250 - rng() * 700, r: 120 + rng() * 260, y: -170 + rng() * 210, speed: (.12 + rng() * .1) * (rng() < .5 ? -1 : 1), a: rng() * PI * 2, flap: rng() * 10 });
      }
    }
  }

  populate();
  const towards = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  let blink = 0;
  return {
    group: root,
    // Turned to the camera every frame; moved only while the table is lively.
    update(dt, time, lively) {
      const camera = table.camera, eye = camera.position;
      for (const mesh of faces) mesh.lookAt(eye);
      // The light's path on the water lies along the line from the room toward the light; a lamp's along the line
      // from the room toward the lamp.
      const height = Math.max(20, eye.y - WATER);
      for (const streak of streaks) {
        const { mesh } = streak;
        if (streak.sun) {
          const flat = Math.hypot(streak.direction.x, streak.direction.z), elevation = Math.atan2(streak.direction.y, flat), spot = height / Math.tan(Math.max(.04, elevation));
          mesh.position.set(eye.x, WATER + 2.5, eye.z); mesh.rotation.y = Math.atan2(-streak.direction.x, -streak.direction.z); mesh.scale.set(1, 1, spot * 2.4);
        } else {
          towards.set(streak.at.x - eye.x, 0, streak.at.z - eye.z); const d = towards.length();
          mesh.position.set(streak.at.x, WATER + 2.5, streak.at.z).addScaledVector(towards, -streak.length * .55 / Math.max(1, d));
          mesh.rotation.y = Math.atan2(-towards.x, -towards.z); mesh.scale.set(1, 1, streak.length);
        }
      }
      if (!lively || !dt) return;
      for (const { tex, speed } of scrolls) { tex.offset.x = (tex.offset.x + speed[0] * dt) % 1; tex.offset.y = (tex.offset.y + speed[1] * dt) % 1; }
      for (const { cloud, speed } of clouds) { cloud.position.x += speed * dt; if (cloud.position.x > 9000) cloud.position.x = -9000; }
      for (const ferry of ferries) {
        ferry.t = (ferry.t + ferry.speed * dt / ferry.from.distanceTo(ferry.to)) % 1;
        // Out and back: the ferry turns round at each pier.
        const going = ferry.t < .5, k = going ? ferry.t * 2 : 2 - ferry.t * 2, eased = k * k * (3 - 2 * k);
        a.copy(going ? ferry.from : ferry.to); b.copy(going ? ferry.to : ferry.from);
        ferry.boat.position.copy(ferry.from).lerp(ferry.to, eased); ferry.boat.position.y = WATER + 1;
        ferry.boat.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        ferry.copy.position.copy(ferry.boat.position); ferry.copy.rotation.copy(ferry.boat.rotation);
        const moving = Math.min(1, Math.sin(k * PI) * 3);
        ferry.wake.visible = moving > .05; ferry.wake.material.opacity = moving * (night ? .2 : .55);
        towards.set(a.x - b.x, 0, a.z - b.z).normalize();
        ferry.wake.position.copy(ferry.boat.position).addScaledVector(towards, 150 * .28 + 140); ferry.wake.position.y = WATER + 2;
        ferry.wake.rotation.set(-PI / 2, 0, Math.atan2(towards.x, towards.z) + PI); ferry.wake.scale.set(150 * .6, 300, 1);
      }
      for (const g of gulls) {
        g.a += g.speed * dt; g.flap += dt;
        g.gull.position.set(g.cx + Math.cos(g.a) * g.r, g.y + Math.sin(g.a * 2.3) * 12, g.cz + Math.sin(g.a) * g.r);
        g.gull.rotation.set(0, -g.a + (g.speed > 0 ? 0 : PI), Math.sin(g.a) * .25);
        // Flaps in short bursts, then glides.
        const beat = Math.sin(g.flap * 9) * (Math.sin(g.flap * .7) > .2 ? .55 : .08);
        g.left.rotation.z = beat; g.right.rotation.z = -beat;
      }
      blink += dt;
      for (const material of beacons) material.color.set(Math.sin(blink * 3) > .4 ? '#ff3b3b' : '#4a1010');
      if (night) for (const material of cables) material.color.setHSL((time * .02) % 1, .75, .62);
      for (const streak of streaks) if (streak.cable && cables[0]) streak.mesh.material.color.copy(cables[0].color);
    },
    // Built again with the models once they have arrived.
    rebuild() {
      for (const child of [...root.children]) { child.traverse(node => { if (node.userData.ownGeometry) node.geometry?.dispose(); if (node.userData.ownMaterial) node.material?.dispose(); }); child.removeFromParent(); }
      textures.splice(0).forEach(t => t.dispose());
      ferries = []; gulls = []; clouds = []; faces = []; scrolls = []; streaks = []; beacons = []; cables = [];
      populate();
    },
  };
}
