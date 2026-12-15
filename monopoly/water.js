// The water of the city map: the Bosphorus, the Golden Horn and the Sea of Marmara, at their true size. The board
// is a map 12 km across (one board unit is 1.35 km), so everything on the water is worked out in metres and
// drawn only as fine as the screen can show it:
// - the colour of the water comes from how far it is from the shore: pale and green in the shallows and the
//   sheltered Golden Horn, deep blue-green out in the channel and the open sea;
// - the surface carries wind waves from 2.4 m to 48 m long, travelling away from the north-easterly poyraz at
//   their real speeds (deep water: a 10 m wave crosses 4 m a second), and in the open Marmara a longer swell from
//   the south-west. Waves too short for the pixels they cover are not drawn; they roughen the water instead, so
//   it glints as the real sea does from the air. Gusts and calm, oily slicks drift across it, and in the
//   channels the slicks lie in long streaks with the current;
// - at the shore the waves turn to meet it, steepen, break into foam that runs in to the quay and bubbles there,
//   and leave lacy foam behind them, in sets: hardest on the open Marmara shores, a little along the Bosphorus,
//   hardly at all up the Golden Horn;
// - the ferries leave wakes: churned white water behind them that settles into a pale scar, and the two arms of
//   a Kelvin wake spreading at 19.5° either side.
// The shore and the depth come from assets/map/water.png, and how much sea the wind has to work on at each place
// from assets/map/water-exposure.png (both by tools/map/build_water.py, measured from the printed map so the
// water ends where the print's does). Nothing here repeats: the waves are sums of components whose
// lengths and directions never line up, the gusts, slicks and foam are noise.
import * as THREE from 'three/webgpu';
import {
  Fn, If, uniform, texture, attribute, vec2, vec3, float, color, positionWorld, fwidth, smoothstep, mix, clamp, sin, cos, exp, max,
  abs, fract, dot, normalize, length, cameraViewMatrix, vec4, mx_noise_float, mx_fractal_noise_float, mx_worley_noise_float,
} from 'three/tsl';

const TAU = Math.PI * 2, G = 9.81;
// 1 where x is below `to`, 0 above `from` (from > to): smoothstep with its edges the other way round, which GLSL
// leaves undefined.
const fall = (from, to, x) => float(1).sub(smoothstep(to, from, x));
// The field's encoding (build_water.py): red, the print's water edge, -24..24 m; green, the shore, -16..112 m;
// blue, sqrt(distance / 2000 m).
const FIELD = { size: 2048, raw: 24, shoreIn: 16, shoreOut: 112, deep: 2000 };
// Where the waves come from: the poyraz blows from the north-east, so its waves travel south-west (x east,
// z south); the swell that the lodos sends up the Marmara travels north-east.
const WIND = Math.atan2(.72, -.69), SWELL = Math.atan2(-.62, .78);

function seeded(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// The wave components: wind sea from 2.4 to 48 m spread about the wind (each slope a·k about .05, together a sea
// of a light breeze), and four swell components from 40 to 85 m.
function spectrum() {
  const rng = seeded(1453), waves = [];
  const add = (lambda, angle, slope, swell) => {
    const k = TAU / lambda;
    waves.push({ lambda, kx: Math.cos(angle) * k, kz: Math.sin(angle) * k, omega: Math.sqrt(G * k), phase: rng() * TAU, slope, dx: Math.cos(angle), dz: Math.sin(angle), swell });
  };
  for (let i = 0; i < 14; i++) {
    const lambda = 2.4 * Math.pow(20, i / 13) * (.9 + rng() * .2);
    const spread = (rng() - .5) * 2 * (rng() < .6 ? .55 : 1.2);
    add(lambda, WIND + spread, .052, false);
  }
  for (let i = 0; i < 4; i++) add(40 + i * 15 + rng() * 6, SWELL + (rng() - .5) * .5, .045, true);
  return waves;
}

/**
 * The sea sheet over the map's square (half is the printed square's half width, inner the field's), at height y.
 * letters is the canvas of lettering that lies on the water. Returns the mesh, the time and night uniforms,
 * wakes(boats) for the ferries, and dispose().
 */
export function buildWater({ half, inner, km, y, letters, requestFrame }) {
  const M = km * 1000;
  const uTime = uniform(0), uNight = uniform(0);

  const field = new THREE.TextureLoader().load(new URL('./assets/map/water.png?v=20261213-24', import.meta.url).href, () => requestFrame?.(), undefined,
    () => console.warn('The water field could not be loaded; the printed sea shows instead.'));
  field.flipY = false; field.colorSpace = THREE.NoColorSpace; field.wrapS = field.wrapT = THREE.ClampToEdgeWrapping;
  field.minFilter = THREE.LinearMipmapLinearFilter; field.magFilter = THREE.LinearFilter; field.generateMipmaps = true;
  const windward = new THREE.TextureLoader().load(new URL('./assets/map/water-exposure.png?v=20261213-24', import.meta.url).href, () => requestFrame?.());
  windward.flipY = false; windward.colorSpace = THREE.NoColorSpace; windward.wrapS = windward.wrapT = THREE.ClampToEdgeWrapping;
  const sheet = new THREE.CanvasTexture(letters || document.createElement('canvas'));
  sheet.flipY = false; sheet.colorSpace = THREE.SRGBColorSpace; sheet.premultiplyAlpha = true; sheet.anisotropy = 8;

  // ---- Where this pixel is, in metres, and how many metres one screen pixel covers here.
  const xz = positionWorld.xz, P = xz.mul(M);
  const px = max(max(fwidth(P.x), fwidth(P.y)), .05);
  const uvF = xz.add(inner).div(2 * inner);
  const at = (du, dv, level = 0) => texture(field, uvF.add(vec2(du, dv)), float(level));
  const here = at(0, 0);
  const edge = here.r.mul(2 * FIELD.raw).sub(FIELD.raw);
  const shore = here.g.mul(FIELD.shoreIn + FIELD.shoreOut).sub(FIELD.shoreIn);
  const deepRoot = here.b;
  // How open the water is round about (the depth field blurred over a kilometre or so), and how much sea the
  // wind has to raise waves over before they get here (water-exposure.png): the Marmara is open, the
  // Bosphorus half so, the Golden Horn and the coves sheltered.
  const open = at(0, 0, 6.5).b;
  const fetch = texture(windward, uvF).r;
  const exposure = smoothstep(.2, .66, fetch);
  // Which way is out from the shore (for the surf), and which way the channel runs (for the streaks).
  const t1 = 1.5 / FIELD.size, t6 = 6 / FIELD.size;
  const seaward = vec2(at(t1, 0).g.sub(at(-t1, 0).g), at(0, t1).g.sub(at(0, -t1).g));
  const outward = normalize(seaward.add(vec2(1e-6, 0)));
  const across = vec2(at(t6, 0, 4).b.sub(at(-t6, 0, 4).b), at(0, t6, 4).b.sub(at(0, -t6, 4).b));
  const channel = smoothstep(.004, .03, length(across)).mul(fall(.95, .4, open));
  const acrossDir = normalize(across.add(vec2(1e-6, 0))), alongDir = vec2(acrossDir.y.negate(), acrossDir.x);

  // ---- Gusts and slicks: patches of rougher and calmer water drifting with the wind, and in the channels long
  // streaks along the current. (Noise of q and of -q together, so the streaks read the same whichever way the
  // channel's direction happens to point.)
  const t = uTime;
  const drift = vec2(Math.cos(WIND), Math.sin(WIND)).mul(t.mul(2.2));
  const q = P.sub(drift).div(820);
  const warp = vec2(mx_noise_float(q.mul(.45).add(11.3)), mx_noise_float(q.mul(.45).add(-27.1))).mul(.9);
  const gust = mx_fractal_noise_float(vec3(q.add(warp), t.mul(.004)), 3, 2.1, .5);
  const sq = vec2(dot(P, alongDir).div(1500), dot(P, acrossDir).div(180)).add(vec2(t.mul(.0011), 0));
  const streak = mx_noise_float(vec3(sq, 3.7)).add(mx_noise_float(vec3(sq.negate(), 3.7)));
  const calm = smoothstep(-.38, .55, gust).mul(mix(1, smoothstep(-.7, .45, streak), channel.mul(.85)));
  // How rough the sea is: the gusts, the shelter, and the shallows within a few metres of the quay.
  const sea = mix(.18, 1, calm).mul(mix(.22, 1, exposure)).mul(smoothstep(-2, 12, shore));

  // ---- The surface, worked out once for the colour, the normal and the roughness: foam, the x and z slopes,
  // and the slope variance too fine to draw. Each wave is only worked out where the screen can show it, and the
  // surf only near the shore. (What the branches use is fixed before them: derivatives and textures sampled
  // with them must stay outside branches.)
  const surface = Fn(() => {
    const p = P.toVar(), pixel = px.toVar(), out = shore.toVar(), open = exposure.toVar(), rough = sea.toVar(), off = outward.toVar();
    const sx = float(0).toVar(), sz = float(0).toVar(), hidden = float(0).toVar(), foam = float(0).toVar();
    const swellSea = open.mul(open).mul(smoothstep(20, 110, out)).toVar();

    // The waves: slopes of every component this pixel can show; the rest only roughen it.
    for (const w of spectrum()) {
      const amount = (w.swell ? swellSea : rough).mul(w.slope);
      const shown = smoothstep(2.2, 5, pixel.reciprocal().mul(w.lambda));
      hidden.addAssign(amount.mul(amount).mul(.5).mul(float(1).sub(shown)));
      If(pixel.lessThan(w.lambda / 2.2), () => {
        const slope = cos(p.x.mul(w.kx).add(p.y.mul(w.kz)).sub(t.mul(w.omega)).add(w.phase)).mul(amount).mul(shown);
        sx.addAssign(slope.mul(w.dx)); sz.addAssign(slope.mul(w.dz));
      });
    }

    // The surf. Waves feel the bottom near the shore and turn to meet it, so their crests run along it: a phase
    // that grows with the distance out, travelling in, wobbled along the shore so no two stretches match.
    const zone = mix(6, 55, open);                // the surf zone's width, m
    If(out.lessThan(zone.mul(3.3)), () => {
      const spacing = mix(10, 24, open);          // breaker to breaker, m
      const period = mix(4.5, 7.5, open);         // s (so the crests come in at 2-3 m/s, as waves do in a metre of water)
      const along = mx_noise_float(p.div(140).add(5.1)).add(mx_noise_float(p.div(47).add(-8.4)).mul(.35));
      const surfPhase = out.div(spacing).add(t.div(period)).add(along.mul(1.6));
      const cycle = fract(surfPhase);             // 0 as a crest passes, rising behind it
      // Sets: a few big waves, then quieter ones; strongest where the shore is open.
      const sets = mix(.45, 1, smoothstep(-.4, .7, sin(t.mul(TAU / 52).add(along.mul(2.3))).add(mx_noise_float(p.div(380).add(2.2)).mul(.6))));
      const swellHere = open.mul(sets);
      // Steepening crests just outside the break show as slope toward the shore.
      const shoal = fall(zone.mul(3.2), zone.mul(.8), out).mul(smoothstep(-1, 4, out)).mul(swellHere);
      const surfSlope = sin(surfPhase.mul(TAU)).mul(TAU * .45).div(spacing).mul(shoal).mul(smoothstep(2.2, 5, spacing.div(pixel)));
      sx.addAssign(off.x.mul(surfSlope)); sz.addAssign(off.y.mul(surfSlope));
      // Breaking: a white crest with foam trailing out behind it, inside the surf zone, plus foam left over from
      // earlier waves, and at the water's edge the wash that piles up and bubbles each time a wave arrives.
      // Where the breakers are closer together than a few pixels, only their average shows (no shimmer).
      const breaking = fall(zone, zone.mul(.45), out).mul(swellHere);
      const crest = mix(float(.33), exp(cycle.mul(-3.2)).add(smoothstep(.9, 1, cycle).mul(.6)), smoothstep(2, 4, spacing.div(pixel)));
      const lace = mix(float(.5), smoothstep(.15, .75, mx_noise_float(vec3(p.div(9).add(off.mul(t.mul(.6))), t.mul(.05))).mul(.5).add(.5)), fall(6, 2.5, pixel));
      const leftover = fall(zone.mul(1.5), 0, out).mul(swellHere).mul(lace).mul(.45);
      const arrive = exp(fract(t.div(period).add(along.mul(1.6)).add(.15)).mul(-3));
      const wash = fall(9, -1, out).mul(mix(.3, 1, open)).mul(mix(.5, 1, arrive.mul(sets)));
      const surfFoam = clamp(breaking.mul(crest).mul(1.4).add(leftover).add(wash), 0, 1);
      // Foam is bubbles, which break up into lace up close; from far off only their average shows.
      const bubbles = mx_worley_noise_float(p.div(4.5).add(off.mul(t.mul(.4))).add(vec2(t.mul(.11), t.mul(-.07))));
      const lacy = smoothstep(float(1).sub(surfFoam), float(1).sub(surfFoam).add(.5), bubbles.mul(1.4)).mul(surfFoam.add(.2).min(1));
      foam.assign(mix(surfFoam, lacy, fall(4, 1.5, pixel).mul(.7)));
    });
    return vec4(foam, sx, sz, hidden);
  })();
  const foam = surface.x, sx = surface.y, sz = surface.z, hidden = surface.w;

  // ---- Colour: pale green in the shallows, deeper blue-green out in the stream, greener and murkier where it
  // is sheltered; a faint, still pattern of silt and depth over all of it.
  const tone = mx_noise_float(P.div(2600).add(.7)).mul(.5).add(mx_noise_float(P.div(900).add(4.4)).mul(.25));
  let body = mix(color('#357c88'), color('#226381'), smoothstep(.03, .22, deepRoot));
  body = mix(body, color('#174a6c'), smoothstep(.22, .7, deepRoot));
  body = mix(body, color('#4f9496'), fall(36, 0, shore).mul(.45));
  body = mix(body, color('#3c7268'), fall(.32, .08, fetch).mul(.75));
  body = body.mul(tone.mul(.12).add(1));
  const night = mix(body.mul(.48), body.mul(vec3(.3, .4, .56)), .5);
  body = mix(body, night, uNight);
  const foamColor = mix(color('#eef2ee'), color('#8d9aa6'), uNight);

  // ---- Lettering printed over the water (the sea names, the piers, the scale bar).
  const uvL = xz.add(half).div(2 * half);
  const ink = texture(sheet, uvL);
  const paper = ink.a;

  const albedo = mix(body, foamColor, foam).mul(float(1).sub(paper)).add(ink.rgb);
  // Normal: the wave slopes, flattened under foam and lettering.
  const flat = float(1).sub(max(foam.mul(.8), paper));
  const normalWorld = normalize(vec3(sx.mul(flat).negate(), 1, sz.mul(flat).negate()));
  const roughness = mix(clamp(hidden.mul(2).add(.004).sqrt().sqrt(), .07, .55), .85, max(foam, paper));
  // After dark the lit waterfronts glow on the water near the quays, broken up by the waves.
  const lights = fall(70, 4, shore).mul(smoothstep(-.2, .8, mx_noise_float(P.div(22).add(vec2(0, t.mul(.05)))))).mul(uNight).mul(float(1).sub(paper));

  const material = new THREE.MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, metalness: 0, ior: 1.333, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.colorNode = albedo;
  material.normalNode = cameraViewMatrix.mul(vec4(normalWorld, 0)).xyz;
  material.roughnessNode = roughness;
  material.opacityNode = clamp(edge.div(px).add(.5), 0, 1);
  material.emissiveNode = color('#ffc477').mul(lights.mul(.16));

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * half, 2 * half), material);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = y; mesh.receiveShadow = true; mesh.renderOrder = 1;

  // ---- Wakes, one ribbon behind each ferry along the way it came.
  const wakeShore = texture(field, xz.add(inner).div(2 * inner), float(0)).g.mul(FIELD.shoreIn + FIELD.shoreOut).sub(FIELD.shoreIn);
  const wakeMaterial = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: .85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  {
    const info = attribute('wake', 'vec4');   // across (-1..1), metres behind the stern, age (s), half width (m)
    const side = info.x, behind = info.y, age = info.z, width = info.w;
    const x = side.mul(width);                                       // metres off the track
    const beam = float(9);
    // The churned water straight behind: wide as the hull and spreading slowly, white for the first couple of
    // hundred metres, then a smooth, paler scar on the water that lasts a kilometre or more.
    const churnWidth = beam.add(behind.mul(.035));
    const core = exp(x.div(churnWidth).pow(2).negate());
    const churn = core.mul(exp(age.div(-7)).mul(exp(behind.div(-230))).add(exp(behind.div(-1300)).mul(.16)));
    // The Kelvin arms at the ribbon's edges, feathered by the short waves that make them up.
    const arm = exp(abs(side).sub(1).mul(width).div(behind.mul(.02).add(4)).pow(2).negate());
    const feather = sin(behind.div(14).add(abs(x).div(9)).mul(TAU)).mul(.35).add(.65);
    const arms = arm.mul(feather).mul(exp(age.div(-6))).mul(exp(behind.div(-420))).mul(.5);
    const breakup = smoothstep(-.6, .5, mx_noise_float(vec3(P.div(11), age.mul(.2))));
    const wake = clamp(churn.mul(mix(.55, 1, breakup)).add(arms.mul(breakup)), 0, 1).mul(smoothstep(0, 8, wakeShore));
    wakeMaterial.colorNode = foamColor;
    wakeMaterial.opacityNode = wake.mul(.85);
  }
  const ribbons = [];
  function wake(boat, beam, stern) {
    const N = 72, geometry = new THREE.BufferGeometry();
    const position = new Float32Array(N * 2 * 3), info = new Float32Array(N * 2 * 4), index = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geometry.setIndex(index);
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('wake', new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    const ribbon = new THREE.Mesh(geometry, wakeMaterial);
    ribbon.frustumCulled = false; ribbon.renderOrder = 2;
    const entry = { boat, ribbon, geometry, position, info, trail: [], beam, stern, N, still: 0, last: null };
    ribbons.push(entry);
    return ribbon;
  }
  // Each frame: drop a point behind the stern every few metres of way made, age them, and lay the ribbon out
  // along them, widening at the Kelvin angle.
  const KELVIN = Math.tan(19.47 * Math.PI / 180), STEP = 9 / M, LIFE = 14;
  function updateWakes(dt) {
    for (const r of ribbons) {
      const { boat, trail, position, info, N } = r, mesh = boat.mesh;
      const heading = mesh.rotation.y, sx = mesh.position.x - Math.sin(heading) * r.stern, sz = mesh.position.z - Math.cos(heading) * r.stern;
      for (const p of trail) p.age += dt;
      // Lying at a pier, the water behind settles: the stern's point ages from when the ferry stopped.
      const moved = r.last ? Math.hypot(sx - r.last[0], sz - r.last[1]) * M : 0;
      r.still = dt > 0 && moved / dt < 1.5 ? r.still + dt : 0; r.last = [sx, sz];
      const last = trail[1];
      if (!trail.length) trail.unshift({ x: sx, z: sz, age: 0 }, { x: sx, z: sz, age: 0 });
      else {
        trail[0].x = sx; trail[0].z = sz; trail[0].age = r.still;
        if (!last || Math.hypot(sx - last.x, sz - last.z) > STEP * 4) trail.splice(1, 0, { x: sx, z: sz, age: 0 });
      }
      while (trail.length > N || (trail.length > 2 && trail[trail.length - 1].age > LIFE)) trail.pop();
      let behind = 0;
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i], a = trail[Math.max(0, i - 1)], b = trail[Math.min(trail.length - 1, i + 1)];
        if (i) behind += Math.hypot(p.x - a.x, p.z - a.z) * M;
        let tx = a.x - b.x, tz = a.z - b.z; const l = Math.hypot(tx, tz);
        if (l < 1e-7) { tx = Math.sin(heading); tz = Math.cos(heading); } else { tx /= l; tz /= l; }
        const widthM = r.beam * M * .5 + behind * KELVIN, w = widthM / M;
        for (const s of [-1, 1]) {
          const v = i * 2 + (s > 0 ? 1 : 0);
          position[v * 3] = p.x - tz * w * s; position[v * 3 + 1] = y + .0006; position[v * 3 + 2] = p.z + tx * w * s;
          info[v * 4] = s; info[v * 4 + 1] = behind; info[v * 4 + 2] = p.age; info[v * 4 + 3] = widthM;
        }
      }
      r.geometry.attributes.position.needsUpdate = true; r.geometry.attributes.wake.needsUpdate = true;
      r.geometry.setDrawRange(0, Math.max(0, trail.length - 1) * 6);
    }
  }

  return {
    mesh, time: uTime, night: uNight, wake,
    update(dt) { uTime.value += dt; updateWakes(dt); },
    dispose() {
      mesh.geometry.dispose(); material.dispose(); wakeMaterial.dispose(); field.dispose(); windward.dispose(); sheet.dispose();
      for (const r of ribbons) r.geometry.dispose();
    },
  };
}
