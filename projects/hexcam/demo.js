// A small working drawing of the HexCam app for its page: the Mac window on wide
// screens, the iPhone screen on narrow ones. Six cameras film one simulated
// drive, and every part reads the same clock `t`. Everything is drawn here, in
// the site's five colors; no screenshots are used.
(function () {
  'use strict';

  var canvas = document.getElementById('hex-demo');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');

  var TAU = Math.PI * 2;
  var FONT = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
  var ASPECT = 1.545;                    // every camera picture
  var DUR = 181;                         // the recording, in seconds
  var START = 13 * 3600 + 36 * 60 + 49;  // time of day at its first frame
  var SPEEDS = [0.25, 0.5, 1, 2, 4];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function mod(a, n) { return ((a % n) + n) % n; }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function minutes(s) { return Math.floor(s / 60) + ':' + two(Math.floor(s % 60)); }

  // ---- the drive ----

  // [second, km/h]; the curve runs smoothly between them
  var KMH = [[0, 6], [8, 12], [14, 5], [24, 30], [32, 44], [40, 26], [46, 14], [54, 31], [61, 29], [68, 36], [77, 20],
             [84, 0], [89, 0], [98, 16], [107, 32], [118, 30], [128, 46], [138, 41], [147, 24], [156, 45], [166, 49], [174, 38], [181, 33]];
  function kmhAt(s) {
    for (var i = 1; i < KMH.length - 1 && KMH[i][0] < s; i++);
    var a = KMH[i - 1], b = KMH[i], k = clamp((s - a[0]) / (b[0] - a[0]), 0, 1);
    return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k);
  }
  function brakeAt(s) { return kmhAt(s) < 0.5 || kmhAt(s + 0.3) - kmhAt(s - 0.3) < -0.75; }
  function steerAt(s) { return Math.round((5 * Math.sin(s * 0.31) + 3 * Math.sin(s * 0.83 + 1)) * clamp(kmhAt(s) / 12, 0, 1)); }
  function blinkAt(s) { return s > 89 && s < 97 ? -1 : (s > 40 && s < 47 ? 1 : 0); }  // -1 left, 1 right
  var DIST = [0];
  for (var q = 1; q <= DUR * 4; q++) DIST.push(DIST[q - 1] + kmhAt((q - 0.5) / 4) / 3.6 / 4);
  function distAt(s) {
    var x = clamp(s * 4, 0, DUR * 4 - 0.001), k = Math.floor(x);
    return DIST[k] + (DIST[k + 1] - DIST[k]) * (x - k);
  }

  // ---- colors: the footage is the same in both themes, the window follows the page ----

  var pal, ui, ink, dark;
  function mix(a, b, k) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * k); }); }
  function css(c, a) { return a === undefined ? 'rgb(' + c + ')' : 'rgba(' + c + ',' + a + ')'; }
  var probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function rgb(value) {
    probe.fillStyle = value.trim();
    probe.fillRect(0, 0, 1, 1);
    return Array.prototype.slice.call(probe.getImageData(0, 0, 1, 1).data, 0, 3);
  }
  function light(c) { return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; }

  function sampleColors() {
    var style = getComputedStyle(document.documentElement);
    var c = [1, 2, 3, 4, 5].map(function (n) { return rgb(style.getPropertyValue('--c' + n)); });
    var night = c[0], blue = c[1], pale = c[2], amber = c[3], red = c[4];
    var bg = rgb(getComputedStyle(document.body).backgroundColor);
    ink = rgb(getComputedStyle(canvas).color);
    dark = light(bg) < 128;
    var white = [255, 255, 255];
    ui = {
      window: dark ? mix(bg, ink, 0.12) : mix(bg, ink, 0.13),
      glow: [amber, blue],
      glass: dark ? mix(bg, ink, 0.22) : mix(bg, white, 0.5),
      button: dark ? mix(bg, ink, 0.32) : mix(bg, white, 0.8),
      edge: dark ? css(ink, 0.2) : css(ink, 0.16),
      dim: css(ink, 0.6), off: css(ink, 0.34),
      track: css(ink, dark ? 0.16 : 0.12), wave: css(ink, dark ? 0.3 : 0.32),
      blue: blue, played: dark ? css(blue) : css(blue, 0.38), playedWave: dark ? css(mix(ink, white, 0.5)) : css(blue),
      onBlue: css(light(blue) < 150 ? mix(pale, white, 0.5) : night),
      red: red, onRed: css(light(red) < 150 ? mix(pale, white, 0.5) : night), amber: amber
    };
    var stone = mix(pale, night, 0.1);
    pal = {
      sky: mix(mix(pale, white, 0.25), blue, 0.1), night: night,
      road: mix(night, pale, 0.42), path: mix(night, pale, 0.6), curb: mix(night, pale, 0.74), line: pale,
      glass: mix(night, blue, 0.14), rubber: mix(night, pale, 0.06), trunk: mix(mix(night, amber, 0.25), pale, 0.1),
      walls: [stone, mix(stone, amber, 0.32), mix(stone, night, 0.55), mix(stone, red, 0.3), mix(stone, blue, 0.16), mix(stone, night, 0.2)],
      shops: [red, blue, amber, mix(night, pale, 0.2)],
      leaves: [amber, mix(amber, red, 0.35), mix(amber, night, 0.35), mix(amber, pale, 0.3)],
      cars: [pale, mix(night, pale, 0.68), mix(blue, night, 0.35), mix(night, pale, 0.2), mix(pale, night, 0.12), mix(red, night, 0.2)],
      red: red
    };
    tints = {};
  }

  // one color, darkened by `shade` and washed out by distance
  var tints = {};
  function tint(c, shade, far) {
    var f = Math.round(clamp((far - 22) / 95, 0, 0.8) * 10);
    var key = c + '|' + shade + '|' + f;
    return tints[key] || (tints[key] = css(mix(mix(c, pal.night, shade), pal.sky, f / 10)));
  }

  // ---- the street (x right, y up, z forward, in meters, the car at 0) ----

  var CAMS = {
    lp: { name: 'Left Pillar', pos: [-0.95, 1.3, 0.4], yaw: -1.2, f: 0.62 },
    f: { name: 'Front', pos: [0, 1.4, 0.7], yaw: 0, f: 0.86 },
    rp: { name: 'Right Pillar', pos: [0.95, 1.3, 0.4], yaw: 1.2, f: 0.62 },
    lr: { name: 'Left Repeater', pos: [-1.0, 1.0, 0.8], yaw: Math.PI + 0.62, f: 0.62, flank: -1 },
    b: { name: 'Back', pos: [0, 1.1, -2.3], yaw: Math.PI, f: 0.62, fisheye: true },
    rr: { name: 'Right Repeater', pos: [1.0, 1.0, 0.8], yaw: Math.PI - 0.62, f: 0.62, flank: 1 }
  };
  Object.keys(CAMS).forEach(function (k) {
    var c = CAMS[k];
    c.sin = Math.sin(c.yaw);
    c.cos = Math.cos(c.yaw);
  });

  var LOOP = 160;  // the street repeats after this many meters
  function around(z, dist) { return mod(z - dist + 68, LOOP) - 68; }

  var walls = [], trees = [], parked = [];
  (function () {
    var i, side;
    for (side = -1; side <= 1; side += 2) {
      for (i = 0; i < 10; i++) {
        var n = i * 7 + (side > 0 ? 3 : 0);
        walls.push({ side: side, z: i * 16, len: 16 - (n % 3 ? 0 : 2.5), h: 9 + (n * 5 % 4) * 3.1, color: n % 6, shop: n % 4 });
      }
      for (i = 0; i < 14; i++) trees.push({ side: side, z: i * LOOP / 14 + (i * 5 % 4), size: 1.7 + (i * 3 % 4) * 0.25, color: (i * 3 + (side > 0 ? 1 : 0)) % 4 });
      for (i = 0; i < 25; i++) {
        if ((i * 7 + (side > 0 ? 2 : 0)) % 5 === 0) continue;  // a free space
        parked.push({ x: side < 0 ? -3.1 : 6.5, z: i * 6.4, van: (i * 3 + (side > 0 ? 1 : 0)) % 4 === 0, color: (i * 5 + (side > 0 ? 2 : 0)) % 5, dir: 1 });
      }
    }
  })();

  var view = null;  // the camera being drawn: where its picture is on the canvas
  // a polygon, cut at the lens and projected; points are [x, y, z]
  function face(points, color) {
    var c = view.cam, out = [], n = points.length, i, near = 0.25;
    var prev = turn(points[n - 1]), cur;
    for (i = 0; i < n; i++) {
      cur = turn(points[i]);
      if ((cur[2] >= near) !== (prev[2] >= near)) {
        var k = (near - prev[2]) / (cur[2] - prev[2]);
        out.push([prev[0] + (cur[0] - prev[0]) * k, prev[1] + (cur[1] - prev[1]) * k, near]);
      }
      if (cur[2] >= near) out.push(cur);
      prev = cur;
    }
    if (out.length < 3) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (i = 0; i < out.length; i++) {
      var s = flat(out[i]);
      if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]);
    }
    ctx.fill();
    function turn(p) {
      var x = p[0] - c.pos[0], z = p[2] - c.pos[2];
      return [x * c.cos - z * c.sin, p[1] - c.pos[1], x * c.sin + z * c.cos];
    }
  }
  function flat(p) {
    var x = p[0] / p[2], y = p[1] / p[2] - 0.06;
    if (view.cam.fisheye) {
      var r = Math.hypot(x, y) || 1e-6, k = Math.atan(r * 1.25) / r;
      x *= k; y *= k;
    }
    return [view.cx + x * view.f, view.cy - y * view.f];
  }
  function ahead(x, z) { var c = view.cam; return (x - c.pos[0]) * c.sin + (z - c.pos[2]) * c.cos; }
  function away(x, z) { var c = view.cam; return Math.hypot(x - c.pos[0], z - c.pos[2]); }

  // flat strips along the road, cut into pieces where the fisheye has to bend them
  var CUTS = [-90, -60, -36, -22, -13, -8, -5, -3, -1, 1, 3, 5, 8, 13, 22, 36, 60, 90];
  function strip(x0, x1, y, color, shade) {
    var cuts = view.cam.fisheye ? CUTS : [-90, 90];
    for (var i = 1; i < cuts.length; i++) {
      var a = cuts[i - 1], b = cuts[i], m = (a + b) / 2;
      if (Math.max(ahead(x0, a), ahead(x1, a), ahead(x0, b), ahead(x1, b)) < 0.25) continue;
      face([[x0, y, a], [x1, y, a], [x1, y, b], [x0, y, b]], tint(color, shade, away((x0 + x1) / 2, m)));
    }
  }

  function drawWall(w, dist) {
    var z0 = around(w.z, dist), z1 = z0 + w.len, x = w.side < 0 ? -8.4 : 12, mid = (z0 + z1) / 2;
    if (Math.max(ahead(x, z0), ahead(x, z1)) < 0.25) return;
    var far = away(x, mid), color = pal.walls[w.color], i;
    function side(a, b, y0, y1, c, shade) { face([[x, y0, a], [x, y1, a], [x, y1, b], [x, y0, b]], tint(c, shade, far)); }
    // the end you can see past the next, lower house
    var end = view.cam.pos[2] < z0 ? z0 : z1, deep = x + w.side * 9;
    face([[x, 0, end], [x, w.h, end], [deep, w.h, end], [deep, 0, end]], tint(color, 0.4, far));
    side(z0, z1, 0, w.h, color, 0.12);
    for (i = 4.3; i < w.h - 1.2; i += 3.1) side(z0 + 0.8, z1 - 0.8, i, i + 1.6, pal.glass, 0);  // rows of windows
    if (far < 60) for (i = z0 + 0.8; i < z1; i += 2.4) side(i + 1.5, Math.min(z1, i + 2.4), 3.6, w.h - 0.5, color, 0.12);  // walls between them
    side(z0 + 0.5, z1 - 0.5, 0, 2.5, pal.glass, 0);
    side(z0 + 0.3, z1 - 0.3, 2.5, 3.4, pal.shops[w.shop], 0);
  }

  function drawTree(tr, dist) {
    var x = tr.side < 0 ? -6.4 : 9.4, z = around(tr.z, dist);
    if (ahead(x, z) < 1) return;
    var far = away(x, z), color = pal.leaves[tr.color], s = tr.size, c = view.cam, i;
    face([[x - 0.13 * c.cos, 0, z + 0.13 * c.sin], [x + 0.13 * c.cos, 0, z - 0.13 * c.sin], [x + 0.1 * c.cos, 4, z - 0.1 * c.sin], [x - 0.1 * c.cos, 4, z + 0.1 * c.sin]], tint(pal.trunk, 0, far));
    var blobs = [[-0.7, 3.9, 0.8, 0.3], [0.75, 4.1, 0.85, 0.22], [0, 5, 1.05, 0.08], [-0.35, 4.5, 0.6, 0], [0.4, 5.3, 0.55, 0]];
    for (i = 0; i < blobs.length; i++) {
      var b = blobs[i], depth = ahead(x, z);
      var lat = (x - c.pos[0]) * c.cos - (z - c.pos[2]) * c.sin + b[0] * s;
      var p = flat([lat, b[1] - c.pos[1], depth]);
      ctx.fillStyle = tint(color, b[3], far);
      ctx.beginPath();
      ctx.arc(p[0], p[1], b[2] * s * view.f / depth, 0, TAU);
      ctx.fill();
    }
  }

  function drawCar(o) {
    var L = o.truck ? 10 : (o.van ? 4.5 : 4.2), w = o.truck ? 1.25 : 0.9;
    var x = o.x, z = o.z, z0 = z - L / 2, z1 = z + L / 2;
    if (Math.max(ahead(x - w, z0), ahead(x + w, z0), ahead(x - w, z1), ahead(x + w, z1)) < 0.25) return;
    var cam = view.cam.pos, far = away(x, z), color = o.truck ? pal.red : pal.cars[o.color];
    var sx = cam[0] > x + w ? 1 : (cam[0] < x - w ? -1 : 0), X = x + sx * w;          // the side we see, if any
    var ez = cam[2] < z0 ? -1 : (cam[2] > z1 ? 1 : 0), Z = ez < 0 ? z0 : z1;          // and the end
    var rear = ez === -o.dir;
    function side(a, b, y0, y1, c, shade, a2, b2) {
      if (sx) face([[X, y0, a], [X, y1, a2 === undefined ? a : a2], [X, y1, b2 === undefined ? b : b2], [X, y0, b]], tint(c, shade, far));
    }
    function end(a, b, y0, y1, c, shade, at, top) {  // a..b across, from -1 to 1
      var zz = at === undefined ? Z : at, zt = top === undefined ? zz : top;
      if (ez) face([[x + a * w, y0, zz], [x + a * w, y1, zt], [x + b * w, y1, zt], [x + b * w, y0, zz]], tint(c, shade, far));
    }
    function wheel(at) {
      if (!sx || far > 34) return;
      var pts = [], i;
      for (i = 0; i < 10; i++) pts.push([X + sx * 0.01, 0.34 + 0.34 * Math.sin(i * TAU / 10), at + 0.34 * Math.cos(i * TAU / 10)]);
      face(pts, tint(pal.rubber, 0, far));
      face(pts.map(function (p) { return [p[0], 0.34 + (p[1] - 0.34) * 0.5, at + (p[2] - at) * 0.5]; }), tint(pal.curb, 0.35, far));
    }
    function lamps(y0, y1) {
      if (far > 60) return;
      end(-0.95, -0.55, y0, y1, rear ? pal.red : pal.line, rear && !o.stop ? 0.25 : 0);
      end(0.55, 0.95, y0, y1, rear ? pal.red : pal.line, rear && !o.stop ? 0.25 : 0);
    }
    face([[x - w - 0.1, 0.01, z0 - 0.15], [x + w + 0.1, 0.01, z0 - 0.15], [x + w + 0.1, 0.01, z1 + 0.15], [x - w - 0.1, 0.01, z1 + 0.15]], tint(pal.road, 0.55, far));

    if (o.truck) {
      side(z1 - 2.2, z1, 0.6, 3.1, pal.line, 0.18);
      end(-0.95, 0.95, 1.2, 3.1, pal.line, 0.25, z1 - 2.2);
      end(-0.8, 0.8, 0.35, 0.95, pal.rubber, 0);
      side(z0, z1 - 2.4, 0.35, 0.95, pal.rubber, 0);
      face([[x - w, 1.35, z0], [x + w, 1.35, z0], [x + w, 1.35, z1 - 2.3], [x - w, 1.35, z1 - 2.3]], tint(pal.red, 0.35, far));
      side(z0, z1 - 2.3, 0.95, 1.35, pal.red, 0.2);
      end(-1, 1, 0.95, 1.35, pal.red, 0.05);
      end(-0.45, 0.45, 1.02, 1.28, pal.leaves[0], 0);
      lamps(0.7, 0.9);
      [z0 + 1, z0 + 2, z0 + 3, z1 - 1.2].forEach(wheel);
      return;
    }
    if (o.van) {
      side(z0, z1, 0.3, 1.85, color, 0.16, z0, o.dir > 0 ? z1 - 0.9 : z1);
      end(-1, 1, 0.3, 1.05, color, 0.05);
      end(-0.97, 0.97, 1.05, 1.85, color, 0.1, Z, rear ? Z : Z - ez * 0.9);
      end(-0.82, 0.82, 1.1, 1.65, pal.glass, 0, Z, rear ? Z : Z - ez * 0.75);
      side(z1 - 2, z1 - 0.95, 1.1, 1.65, pal.glass, 0);
    } else {
      face([[x - w, 0.92, z0], [x + w, 0.92, z0], [x + w, 0.92, z1], [x - w, 0.92, z1]], tint(color, 0, far));
      side(z0, z1, 0.3, 0.92, color, 0.16);
      end(-1, 1, 0.3, 0.92, color, 0.06);
      // the cabin leans in at both ends
      var c0 = z - 1.75, c1 = z + 1.05, t0 = z - 1.2, t1 = z + 0.35, face0 = ez < 0 ? c0 : c1, face1 = ez < 0 ? t0 : t1;
      side(c0, c1, 0.92, 1.46, color, 0.12, t0, t1);
      side(c0 + 0.3, c1 - 0.3, 0.95, 1.38, pal.glass, 0, t0 + 0.12, t1 - 0.12);
      end(-0.95, 0.95, 0.92, 1.46, color, 0.02, face0, face1);
      end(-0.85, 0.85, 0.96, 1.39, pal.glass, 0, face0, face1);
    }
    if (far < 40) { end(-1, 1, 0.3, 0.45, pal.rubber, 0); end(-0.28, 0.28, 0.5, 0.64, pal.line, 0); }
    lamps(0.66, 0.84);
    wheel(z0 + 0.85);
    wheel(z1 - 0.85);
  }

  function drawStreet(key, x, y, w, h, scene) {
    var cam = CAMS[key], cy = y + h * (cam.fisheye ? 0.36 : 0.47), i;
    view = { cam: cam, cx: x + w / 2, cy: cy, f: w * cam.f };
    var horizon = flat([0, 0, 1])[1];
    var g = ctx.createLinearGradient(0, y, 0, horizon);
    g.addColorStop(0, css(mix(pal.sky, pal.night, 0.12)));
    g.addColorStop(1, css(pal.sky));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    g = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.2);
    g.addColorStop(0, tint(pal.road, 0, 90));
    g.addColorStop(1, tint(pal.road, 0, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x, horizon, w, h);

    scene.walls.sort(byDistance).forEach(function (o) { drawWall(o, scene.dist); });
    strip(-8.4, -4.2, 0.02, pal.path, 0);
    strip(7.7, 12, 0.02, pal.path, 0);
    strip(-4.35, -4.15, 0.03, pal.curb, 0);
    strip(7.65, 7.85, 0.03, pal.curb, 0);
    for (i = 0; i < 20; i++) {  // the dashed line between the lanes
      var z = around(i * 8, scene.dist);
      if (ahead(1.9, z + 1) > 0.3) face([[1.82, 0.01, z], [1.98, 0.01, z], [1.98, 0.01, z + 2.6], [1.82, 0.01, z + 2.6]], tint(pal.line, 0.04, away(1.9, z)));
    }
    scene.trees.sort(byDistance).forEach(function (o) { drawTree(o, scene.dist); });
    scene.cars.sort(byDistance).forEach(drawCar);

    // what the lens and the car's own body add
    ctx.fillStyle = css(mix(pal.night, pal.cars[2], 0.25));
    if (cam.flank) {
      var edge = cam.flank < 0 ? x : x + w, d = -cam.flank;
      ctx.beginPath();
      ctx.moveTo(edge, y + h * 0.36);
      ctx.lineTo(edge + d * w * 0.035, y + h * 0.42);
      ctx.lineTo(edge + d * w * 0.06, y + h);
      ctx.lineTo(edge, y + h);
      ctx.fill();
    }
    if (cam.fisheye) {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h * 1.22, w * 0.62, h * 0.36, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = css(pal.night);
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.ellipse(x + w / 2, y + h * 0.5, w * 0.53, h * 0.6, 0, 0, TAU, true);
      ctx.fill('evenodd');
    } else {
      g = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.38, x + w / 2, y + h / 2, w * 0.68);
      g.addColorStop(0, css(pal.night, 0));
      g.addColorStop(1, css(pal.night, key === 'f' ? 0.3 : 0.6));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    }

    function byDistance(a, b) {
      return away(spot(b)[0], spot(b)[1]) - away(spot(a)[0], spot(a)[1]);
    }
    function spot(o) { return o.len ? [o.side * 9, around(o.z, scene.dist) + 8] : (o.size ? [o.side * 8, around(o.z, scene.dist)] : [o.x, o.z]); }
  }

  function sceneAt(s) {
    var dist = distAt(s), v = kmhAt(s) / 3.6, stop = brakeAt(s);
    var cars = parked.map(function (p) { return { x: p.x, z: around(p.z, dist), van: p.van, color: p.color, dir: p.dir }; });
    // the others drive along with us
    cars.push({ x: 0.05, z: 8.4 + v * 0.55, color: 1, dir: 1, stop: stop });
    cars.push({ x: -0.05, z: -(9 + v * 0.5), color: 3, dir: 1 });
    cars.push({ x: 3.75, z: 20 + 5 * Math.sin(dist / 70), truck: true, dir: 1, stop: stop });
    cars.push({ x: 3.8, z: 0.4 + 3.4 * Math.sin(dist / 55 + 1), color: 2, dir: 1 });
    cars.push({ x: 3.8, z: -11.5 + 2 * Math.sin(dist / 47 + 2), van: true, color: 0, dir: 1 });
    return { dist: dist, walls: walls.slice(), trees: trees.slice(), cars: cars };
  }

  // ---- the window ----

  // the app's layouts: [camera, x, y, width, height] as shares of the camera area
  var T = 1 / 3;
  var LAYOUTS = [
    { name: 'Grid', cams: { lp: [0, 0, T, 0.5], f: [T, 0, T, 0.5], rp: [2 * T, 0, T, 0.5], lr: [0, 0.5, T, 0.5], b: [T, 0.5, T, 0.5], rr: [2 * T, 0.5, T, 0.5] } },
    { name: 'Center', cams: { lp: [0, 0, 0.3, 0.46], lr: [0, 0.54, 0.3, 0.46], f: [0.3, 0, 0.4, 0.62], b: [0.4, 0.68, 0.2, 0.32], rp: [0.7, 0, 0.3, 0.46], rr: [0.7, 0.54, 0.3, 0.46] } },
    { name: 'Front Focus', cams: { f: [0, 0, 2 * T, 1], b: [2 * T, 0, T, 0.48], lr: [2 * T, 0.5, T / 2, 0.25], rr: [2.5 * T, 0.5, T / 2, 0.25], lp: [2 * T, 0.75, T / 2, 0.25], rp: [2.5 * T, 0.75, T / 2, 0.25] } }
  ];
  var PHONE = { f: [0, 0, 1, 0.62], lr: [0, 0.63, T, 0.18], b: [T, 0.63, T, 0.18], rr: [2 * T, 0.63, T, 0.18], lp: [T / 2, 0.82, T, 0.18], rp: [1.5 * T, 0.82, T, 0.18] };

  var W = 0, H = 0, u = 1, phone = false;       // u: size of one design point
  var t = 64, rate = 2, layout = 0, big = null;  // big: the enlarged camera
  var sidebar = false, map = false, menu = false;
  var hits = [], line = null, tiles = {};
  function moves() { return document.documentElement.classList.contains('move'); }
  var playing = moves(), scrubbing = false, dirty = true, inView = true;

  function resize() {
    var w = canvas.clientWidth || canvas.parentNode.clientWidth;
    if (!w) return;
    phone = w < 600;
    W = w;
    u = phone ? w / 330 : clamp(w / 1130, 0.76, 1.1);
    H = Math.round(phone ? w * 1.62 : Math.max(w * 0.583, 380));
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tiles = {};
    dirty = draw(0);
  }

  function round(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function glass(x, y, w, h, r, fill) {
    round(x, y, w, h, r);
    ctx.fillStyle = fill || css(ui.glass);
    ctx.fill();
    round(x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5);
    ctx.strokeStyle = ui.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function text(str, x, y, size, weight, color, align) {
    ctx.font = weight + ' ' + (size * u).toFixed(2) + 'px ' + FONT;
    ctx.fillStyle = color || css(ink);
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
    return ctx.measureText(str).width;
  }
  function stroke(points, width, color) {  // points relative to nothing, already on the canvas
    ctx.beginPath();
    points.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = color || css(ink);
    ctx.stroke();
  }
  function shape(points, color) {
    ctx.beginPath();
    points.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.fillStyle = color || css(ink);
    ctx.fill();
  }
  function hit(x, y, w, h, act) { hits.push([x, y, w, h, act]); }

  // icons, centered on x, y; s is one design point
  var ICON = {
    play: function (x, y, s, c) { shape([[x - 4 * s, y - 6 * s], [x + 6.5 * s, y], [x - 4 * s, y + 6 * s]], c); },
    pause: function (x, y, s, c) { ctx.fillStyle = c; ctx.fillRect(x - 4.4 * s, y - 5.5 * s, 3.2 * s, 11 * s); ctx.fillRect(x + 1.2 * s, y - 5.5 * s, 3.2 * s, 11 * s); },
    first: function (x, y, s, c) { ctx.fillStyle = c; ctx.fillRect(x - 5.5 * s, y - 4.5 * s, 2 * s, 9 * s); shape([[x + 5 * s, y - 4.5 * s], [x - 3 * s, y], [x + 5 * s, y + 4.5 * s]], c); },
    last: function (x, y, s, c) { ctx.fillStyle = c; ctx.fillRect(x + 3.5 * s, y - 4.5 * s, 2 * s, 9 * s); shape([[x - 5 * s, y - 4.5 * s], [x + 3 * s, y], [x - 5 * s, y + 4.5 * s]], c); },
    five: function (x, y, s, c, dir) {
      ctx.beginPath();
      if (dir < 0) ctx.arc(x, y, 5.6 * s, -Math.PI * 0.62, Math.PI * 1.25); else ctx.arc(x, y, 5.6 * s, -Math.PI * 0.38, Math.PI * 1.75 - Math.PI * 2, true);
      ctx.lineWidth = 1.2 * s; ctx.lineCap = 'round'; ctx.strokeStyle = c; ctx.stroke();
      shape([[x + dir * 0.6 * s, y - 8.4 * s], [x + dir * 0.6 * s, y - 3.4 * s], [x + dir * 4 * s, y - 5.9 * s]], c);
      text('5', x, y + 0.4 * s, 6.4 * s / u, 700, c, 'center');
    },
    wheel: function (x, y, s, c, deg) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(deg * Math.PI / 180);
      ctx.strokeStyle = ctx.fillStyle = c;
      ctx.lineWidth = 2 * s;
      ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.arc(0, 0, 9.4 * s, 0, TAU); ctx.stroke();
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath(); ctx.moveTo(-9 * s, 0); ctx.lineTo(9 * s, 0); ctx.moveTo(0, 0); ctx.lineTo(0, 9 * s); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 3 * s, 0, TAU); ctx.fill();
      ctx.restore();
    },
    turn: function (x, y, s, c, dir) { shape([[x + dir * 5 * s, y], [x, y - 4.8 * s], [x, y - 1.9 * s], [x - dir * 5 * s, y - 1.9 * s], [x - dir * 5 * s, y + 1.9 * s], [x, y + 1.9 * s], [x, y + 4.8 * s]], c); },
    layout: function (x, y, s, c) {
      ctx.strokeStyle = c; ctx.lineWidth = 1.2 * s;
      [[-7, -4.6, 7, 3.6], [-7, 1, 7, 3.6], [2, -4.6, 5, 9.2]].forEach(function (r) { round(x + r[0] * s, y + r[1] * s, r[2] * s, r[3] * s, 1 * s); ctx.stroke(); });
    },
    grid: function (x, y, s, c) {
      ctx.strokeStyle = c; ctx.lineWidth = 1 * s;
      for (var i = 0; i < 6; i++) { round(x + (i % 3 * 5 - 7) * s, y + (i < 3 ? -5 : 1) * s, 4 * s, 4 * s, 0.8 * s); ctx.stroke(); }
    },
    sidebar: function (x, y, s, c) {
      ctx.strokeStyle = c; ctx.lineWidth = 1.2 * s;
      round(x - 7 * s, y - 5.2 * s, 14 * s, 10.4 * s, 2 * s); ctx.stroke();
      stroke([[x - 2 * s, y - 5 * s], [x - 2 * s, y + 5 * s]], 1.2 * s, c);
      [-2.4, 0, 2.4].forEach(function (d) { stroke([[x - 5 * s, y + d * s], [x - 4 * s, y + d * s]], 1 * s, c); });
    },
    share: function (x, y, s, c) {
      stroke([[x - 2.6 * s, y - 1.8 * s], [x - 5 * s, y - 1.8 * s], [x - 5 * s, y + 6.4 * s], [x + 5 * s, y + 6.4 * s], [x + 5 * s, y - 1.8 * s], [x + 2.6 * s, y - 1.8 * s]], 1.2 * s, c);
      stroke([[x, y + 2.6 * s], [x, y - 6.6 * s]], 1.2 * s, c);
      stroke([[x - 2.6 * s, y - 4.2 * s], [x, y - 6.8 * s], [x + 2.6 * s, y - 4.2 * s]], 1.2 * s, c);
    },
    cut: function (x, y, s, c) {
      ctx.strokeStyle = c; ctx.lineWidth = 1.1 * s;
      [-1, 1].forEach(function (d) {
        ctx.beginPath(); ctx.arc(x - 4.4 * s, y + d * 3 * s, 1.9 * s, 0, TAU); ctx.stroke();
        stroke([[x - 2.8 * s, y + d * 2 * s], [x + 6 * s, y - d * 3.4 * s]], 1.1 * s, c);
      });
    },
    folds: function (x, y, s, c) {
      stroke([[x - 6 * s, y - 3.6 * s], [x - 2 * s, y - 5.4 * s], [x + 2 * s, y - 3.6 * s], [x + 6 * s, y - 5.4 * s], [x + 6 * s, y + 3.6 * s], [x + 2 * s, y + 5.4 * s], [x - 2 * s, y + 3.6 * s], [x - 6 * s, y + 5.4 * s], [x - 6 * s, y - 3.6 * s]], 1.2 * s, c);
      stroke([[x - 2 * s, y - 5.4 * s], [x - 2 * s, y + 3.6 * s]], 1.2 * s, c);
      stroke([[x + 2 * s, y - 3.6 * s], [x + 2 * s, y + 5.4 * s]], 1.2 * s, c);
    },
    chevron: function (x, y, s, c, dir) { stroke([[x - 3 * s, y - dir * 1.5 * s], [x, y + dir * 1.5 * s], [x + 3 * s, y - dir * 1.5 * s]], 1.5 * s, c); }
  };

  function icon(name, x, y, s, color, extra) { ICON[name](x, y, s, color || css(ink), extra); }
  function circle(x, y, r, name, act, fill, color, dir) {
    glass(x - r, y - r, r * 2, r * 2, r, fill || css(ui.button));
    icon(name, x, y, u, color, dir);
    if (act) hit(x - r, y - r, r * 2, r * 2, act);
  }

  function drawToolbar(left) {
    var y = 21 * u, r = 14 * u, x, w;
    if (!sidebar) [20, 38, 56].forEach(function (d) { glass(d * u - 5.5 * u, y - 5.5 * u, 11 * u, 11 * u, 6 * u); });
    if (W >= 860) circle(sidebar ? left + 18 * u : 90 * u, y, r, 'sidebar', function () { sidebar = !sidebar; });

    w = 206 * u; x = (left + W) / 2 - w / 2;
    glass(x, y - r, w, r * 2, r);
    text('Nov 16, 2026 at 13:39', x + w / 2, y - 5 * u, 10.6, 700, null, 'center');
    text('Saved from the dashcam', x + w / 2, y + 6.4 * u, 8.6, 400, ui.dim, 'center');

    x = W - 7 * u - r * 2;
    circle(x + r, y, r, 'share', null, null, ui.dim);
    w = 106 * u; x -= w + 7 * u;
    glass(x, y - r, w, r * 2, r);
    text('In', x + 18 * u, y, 10.6, 600, null, 'center');
    text('Out', x + 53 * u, y, 10.6, 600, null, 'center');
    icon('cut', x + 88 * u, y, u, ui.off);
    ctx.fillStyle = ui.edge;
    ctx.fillRect(x + 35 * u, y - 6 * u, 1, 12 * u);
    ctx.fillRect(x + 71 * u, y - 6 * u, 1, 12 * u);

    ctx.font = '600 ' + (10.6 * u) + 'px ' + FONT;
    var name = LAYOUTS[layout].name, nw = ctx.measureText(name).width;
    w = nw + 88 * u; x -= w + 7 * u;
    glass(x, y - r, w, r * 2, r);
    icon('layout', x + 19 * u, y, u);
    text(name, x + 32 * u, y, 10.6, 600);
    icon('chevron', x + 41 * u + nw, y, u, null, 1);
    icon('grid', x + w - 18 * u, y, u, ui.off);
    hit(x, y - r, w, r * 2, function () { menu = !menu; });
    return x;
  }

  function drawMenu(x) {
    var y = 39 * u, w = 132 * u, row = 25 * u;
    hit(0, 0, W, H, function () { menu = false; });  // anywhere else closes it
    glass(x, y, w, row * LAYOUTS.length + 10 * u, 12 * u, css(ui.button));
    LAYOUTS.forEach(function (l, i) {
      var ry = y + 5 * u + row * (i + 0.5);
      if (i === layout) stroke([[x + 12 * u, ry], [x + 15 * u, ry + 3 * u], [x + 20 * u, ry - 3.5 * u]], 1.6 * u);
      text(l.name, x + 28 * u, ry, 11.4, 500);
      hit(x, ry - row / 2, w, row, function () { layout = i; big = null; menu = false; });
    });
  }

  // Each picture glides to its new place when the layout changes.
  function drawTiles(x, y, w, h, dt) {
    var cams = phone ? PHONE : LAYOUTS[layout].cams, gap = (phone ? 7 : 6) * u, rim = (phone ? 3 : 4) * u;
    var scene = sceneAt(t), step = moves() && dt ? 1 - Math.exp(-dt * 14) : 1, gliding = false;
    var order = Object.keys(CAMS).filter(function (k) { return k !== big; });
    if (big) order.push(big);
    if (phone && map) { drawMap(x + gap / 2, y + h * 0.63, w - gap, h * 0.37 - gap / 2); order = order.filter(function (k) { return k === (big || 'f'); }); }
    order.forEach(function (k) {
      var c = cams[k];
      var cell = big ? (k === big ? [x, y, w, phone && map ? h * 0.62 : h] : null) : [x + c[0] * w, y + c[1] * h, c[2] * w, c[3] * h];
      var now = tiles[k], goal;
      if (cell) {
        var tw = Math.min(cell[2] - gap, (cell[3] - gap) * ASPECT), th = tw / ASPECT;
        goal = [cell[0] + (cell[2] - tw) / 2, cell[1] + (cell[3] - th) / 2, tw, th, 1];
      } else goal = now ? [now[0], now[1], now[2], now[3], 0] : [0, 0, 1, 1, 0];
      if (!now) now = tiles[k] = goal.slice();
      for (var i = 0; i < 5; i++) {
        now[i] += (goal[i] - now[i]) * step;
        if (Math.abs(goal[i] - now[i]) > (i === 4 ? 0.02 : 0.4)) gliding = true; else now[i] = goal[i];
      }
      if (now[4] < 0.03) return;
      ctx.globalAlpha = now[4];
      glass(now[0], now[1], now[2], now[3], (phone ? 10 : 11) * u);
      ctx.save();
      round(now[0] + rim, now[1] + rim, now[2] - rim * 2, now[3] - rim * 2, 7 * u);
      ctx.clip();
      drawStreet(k, now[0] + rim, now[1] + rim, now[2] - rim * 2, now[3] - rim * 2, scene);
      ctx.restore();
      ctx.globalAlpha = 1;
      if (k === big) {
        ctx.font = '600 ' + 10 * u + 'px ' + FONT;
        glass(now[0] + 12 * u, now[1] + 12 * u, ctx.measureText(CAMS[k].name).width + 18 * u, 21 * u, 11 * u);
        text(CAMS[k].name, now[0] + 21 * u, now[1] + 22.8 * u, 10, 600);
      }
      if (cell) hit(goal[0], goal[1], goal[2], goal[3], { camera: k });
    });
    return gliding;
  }

  // the timeline is a graph of the speed; the part already played is blue
  function drawLine(x, y, w, h, r) {
    line = [x, y, w, h];
    var px = x + w * t / DUR, i;
    function area(color) {
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      for (i = 0; i <= w; i += 2) ctx.lineTo(x + i, y + h - h * (0.05 + 0.8 * kmhAt(i / w * DUR) / 50));
      ctx.lineTo(x + w, y + h);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.save();
    round(x, y, w, h, r);
    ctx.clip();
    ctx.fillStyle = ui.track;
    ctx.fillRect(px, y, x + w - px, h);
    ctx.fillStyle = ui.played;
    ctx.fillRect(x, y, px - x, h);
    ctx.save();
    ctx.beginPath(); ctx.rect(px, y, x + w - px, h); ctx.clip();
    area(ui.wave);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, px - x, h); ctx.clip();
    area(ui.playedWave);
    ctx.restore();
    ctx.fillStyle = css(ui.glass);  // the car saves one file a minute
    [60, 120].forEach(function (s) { ctx.fillRect(Math.round(x + w * s / DUR) - 1, y, 2, h); });
    ctx.fillStyle = dark ? css(ink) : css(ui.blue);
    ctx.fillRect(px - 1, y, 2, h);
    ctx.restore();
  }

  function clock() {
    var s = START + Math.floor(t);
    return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
  }

  // steering, blinkers, speed, gear and brake, from right to left
  function drawReadout(right, y, wheelX) {
    var steer = steerAt(t), turn = blinkAt(t), on = mod(t * 1.5, 1) < 0.6, brake = brakeAt(t), x = right, w = 50 * u, h = 28 * u;
    round(x - w, y - h / 2, w, h, h / 2);
    ctx.fillStyle = brake ? css(ui.red) : css(ink, 0.08);
    ctx.fill();
    text('BRAKE', x - w / 2, y + 0.5, 8.6, 700, brake ? ui.onRed : ui.off, 'center');
    x -= w + 15 * u;
    ['D', 'N', 'R', 'P'].forEach(function (g, i) {
      text(g, x - i * 11.6 * u, y, 9.6, 700, i ? ui.off : null, 'center');
      if (!i) { ctx.fillStyle = ui.dim; ctx.fillRect(x - 4 * u, y + 7 * u, 8 * u, 1.6 * u); }
    });
    x -= 52 * u;
    icon('turn', x, y, u, turn > 0 && on ? css(ui.amber) : ui.off, 1);
    x -= 17 * u;
    x -= text('km/h', x, y + 5 * u, 8.2, 500, ui.dim, 'right') + 6 * u;
    text(String(Math.round(kmhAt(t))), x, y + 0.5, 23, 700, null, 'right');
    x -= 41 * u;
    icon('turn', x, y, u, turn < 0 && on ? css(ui.amber) : ui.off, -1);
    x = wheelX || x - 28 * u;
    icon('wheel', x, y, u, css(ink), steer * 4);
    if (!wheelX) text(steer + '°', x - 17 * u, y, 9.6, 600, ui.dim, 'right');
  }

  function drawPanel(left) {
    var h = 79 * u, x = left + 6 * u, y = H - h - 7 * u, w = W - x - 6 * u, by = y + 55 * u, r = 14.4 * u, bx = x + 9 * u + r;
    glass(x, y, w, h, 16 * u);
    drawLine(x + 9 * u, y + 9 * u, w - 18 * u, 24 * u, 8 * u);
    circle(bx, by, r, 'first', function () { seek(t % 60 > 2 ? t - t % 60 : t - t % 60 - 60); });
    circle(bx + 33.5 * u, by, r, 'five', function () { seek(t - 5); }, null, null, -1);
    circle(bx + 67 * u, by, r, playing ? 'pause' : 'play', toggle, css(ui.blue), ui.onBlue);
    circle(bx + 100.5 * u, by, r, 'five', function () { seek(t + 5); }, null, null, 1);
    circle(bx + 134 * u, by, r, 'last', function () { seek(t - t % 60 + 60); });
    var sx = bx + 157 * u, label = SPEEDS[rate] + '×';
    glass(sx, by - r, 49 * u, r * 2, r, css(ui.button));
    text(label, sx + 20 * u, by, 10.6, 600, null, 'center');
    icon('chevron', sx + 38 * u, by, u * 0.8, null, -1);
    hit(sx, by - r, 49 * u, r * 2, function () { rate = (rate + 1) % SPEEDS.length; });
    text(clock(), sx + 60 * u, by - 5 * u, 12, 700);
    text(minutes(t) + ' / ' + minutes(DUR), sx + 60 * u, by + 8 * u, 8.8, 500, ui.dim);
    drawReadout(x + w - 9 * u, by);
    return y;
  }

  // streets that slide under the car, with the route in blue
  function drawMap(x, y, w, h) {
    var dist = distAt(t), scale = 0.62 * u, cx = x + w / 2, cy = y + h * 0.56, i;
    var ground = dark ? mix(pal.night, ui.blue, 0.2) : mix(pal.sky, ui.blue, 0.05), street = dark ? css(mix(ground, pal.line, 0.26)) : css(mix(ground, [255, 255, 255], 0.75));
    function bend(d) { return 46 * Math.sin(d / 210) + 14 * Math.sin(d / 71); }
    function at(d, off) { return [cx + (bend(d) - bend(dist) + off) * scale, cy - (d - dist) * scale]; }
    function path(off, width, color, from, to) {
      var pts = [];
      for (var d = from; d <= to; d += 12) pts.push(at(d, off));
      stroke(pts, width * u, color);
    }
    ctx.save();
    round(x, y, w, h, 11 * u);
    ctx.clip();
    ctx.fillStyle = css(ground);
    ctx.fillRect(x, y, w, h);
    var span = Math.ceil((h / scale + 60) / 12) * 12, d0 = Math.floor((dist - span) / 12) * 12, d1 = dist + span;
    [-190, -95, 82, 175].forEach(function (off) { path(off, 4, street, d0, d1); });
    for (i = Math.floor(d0 / 88); i * 88 < d1; i++) {
      var tilt = (mod(i * 5, 7) - 3) * 9;
      stroke([at(i * 88 + tilt, -420), at(i * 88 - tilt, 420)], (mod(i, 3) ? 3.4 : 6) * u, street);
    }
    path(0, 8, street, d0, d1);
    path(0, 4, css(ui.blue), Math.max(d0, 0), d1);
    ctx.fillStyle = css(ui.blue);
    ctx.beginPath(); ctx.arc(cx, cy, 9 * u, 0, TAU); ctx.fill();
    shape([[cx, cy - 5.4 * u], [cx + 4 * u, cy + 4.4 * u], [cx, cy + 2.2 * u], [cx - 4 * u, cy + 4.4 * u]], ui.onBlue);
    ctx.restore();
    round(x + 0.5, y + 0.5, w - 1, h - 1, 11 * u);
    ctx.strokeStyle = ui.edge; ctx.lineWidth = 1; ctx.stroke();
  }

  var EVENTS = [['Monday, 16 November 2026'], ['13:39', 'Saved from the dashcam', '3:01'], ['08:12', 'Recent', '10:05'], ['Sunday, 15 November 2026'], ['19:37', 'Sentry', '1:58'], ['12:42', 'Saved from the dashcam', '11:03'], ['Friday, 13 November 2026'], ['17:50', 'Saved from the dashcam', '8:01']];
  function drawSidebar(w) {
    var x = 6 * u, y = 6 * u, h = H - 13 * u, i, row;
    glass(x, y, w, h, 16 * u);
    text('Library', x + 14 * u, y + 17 * u, 11, 700);
    text('On this Mac', x + 14 * u, y + 30 * u, 8.6, 400, ui.dim);
    var fy = y + 43 * u, fw = (w - 16 * u) / 4;
    round(x + 8 * u, fy, w - 16 * u, 23 * u, 12 * u); ctx.fillStyle = ui.track; ctx.fill();
    round(x + 8 * u, fy, fw, 23 * u, 12 * u); ctx.fillStyle = css(ui.blue); ctx.fill();
    ['All', 'Saved', 'Sentry', 'Recent'].forEach(function (f, k) { text(f, x + 8 * u + fw * (k + 0.5), fy + 11.8 * u, 9.4, 600, k ? null : ui.onBlue, 'center'); });
    var mapH = Math.min(h * 0.32, w), top = y + h - mapH - 8 * u;
    for (i = 0, row = fy + 38 * u; i < EVENTS.length && row < top - 20 * u; i++) {
      var e = EVENTS[i];
      if (e.length === 1) { text(e[0], x + 14 * u, row, 8.4, 600, ui.dim); row += 23 * u; continue; }
      if (i === 1) { round(x + 8 * u, row - 15 * u, w - 16 * u, 30 * u, 8 * u); ctx.fillStyle = ui.track; ctx.fill(); }
      text(e[0], x + 14 * u, row - 5.4 * u, 10.4, 700);
      text(e[1], x + 14 * u, row + 6.4 * u, 8.4, 400, ui.dim);
      text(e[2], x + w - 14 * u, row + 6.4 * u, 8.4, 400, ui.dim, 'right');
      row += (EVENTS[i + 1] && EVENTS[i + 1].length === 1 ? 32 : 34) * u;
    }
    drawMap(x + 8 * u, top, w - 16 * u, mapH);
  }

  function drawPhone(dt) {
    var pad = 7 * u, r = 17 * u, y = 25 * u;
    glass(pad, y - r, r * 2, r * 2, r);
    stroke([[pad + r + 2.5 * u, y - 5.5 * u], [pad + r - 3 * u, y], [pad + r + 2.5 * u, y + 5.5 * u]], 1.8 * u);
    text('Nov 16, 2026', 107 * u, y - 5.5 * u, 12.4, 700, null, 'center');
    text('Saved from the dashcam', 107 * u, y + 8 * u, 8.8, 400, ui.dim, 'center');
    var w = 126 * u, x = W - pad - w;
    glass(x, y - r, w, r * 2, r);
    [-3.4, 0.2, 3.8].forEach(function (d, i) {  // sliders
      stroke([[x + 17 * u, y + (d - 0.2) * 1.4 * u], [x + 33 * u, y + (d - 0.2) * 1.4 * u]], 1.2 * u);
      ctx.beginPath(); ctx.arc(x + (i === 1 ? 29 : 21 + i) * u, y + (d - 0.2) * 1.4 * u, 1.9 * u, 0, TAU); ctx.fillStyle = css(ui.glass); ctx.fill(); ctx.lineWidth = 1.2 * u; ctx.strokeStyle = css(ink); ctx.stroke();
    });
    icon('share', x + 63 * u, y, u * 1.1);
    icon('layout', x + 102 * u, y, u * 1.25);

    var ph = 74 * u, py = H - ph - pad, my = py - 30 * u;
    var gliding = drawTiles(pad - 3.5 * u, y + r + 7 * u, W - pad * 2 + 7 * u, my - y - r - 12 * u, dt);
    glass(pad, my, W - pad * 2, 24 * u, 12 * u);
    icon('folds', W / 2 - 34 * u, my + 12 * u, u * 0.9);
    text(map ? 'Hide Map' : 'Show Map', W / 2 - 20 * u, my + 12.4 * u, 10.8, 600);
    hit(pad, my, W - pad * 2, 24 * u, function () { map = !map; big = null; });

    glass(pad, py, W - pad * 2, ph, 18 * u);
    circle(pad + 20 * u, py + 20 * u, 13.4 * u, playing ? 'pause' : 'play', toggle, css(ui.blue), ui.onBlue);
    drawLine(pad + 40 * u, py + 7 * u, W - pad * 2 - 112 * u, 26 * u, 13 * u);
    text(clock(), W - pad - 11 * u, py + 14.5 * u, 12, 700, null, 'right');
    text(minutes(t) + ' / ' + minutes(DUR), W - pad - 11 * u, py + 27.4 * u, 8.8, 500, ui.dim, 'right');
    drawReadout(W - pad - 6 * u, py + 53 * u, pad + 20 * u);
    return gliding;
  }

  function draw(dt) {
    var gliding, bar = 0, left = 0;
    hits = [];
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    round(0, 0, W, H, (phone ? 24 : 14) * u);
    ctx.clip();
    ctx.fillStyle = css(ui.window);
    ctx.fillRect(0, 0, W, H);
    ui.glow.forEach(function (c, i) {  // the glass takes on a little of the picture's color
      var g = ctx.createRadialGradient(W * (i ? 0.85 : 0.2), H * (i ? 0.15 : 0.6), 0, W * (i ? 0.85 : 0.2), H * (i ? 0.15 : 0.6), W * 0.5);
      g.addColorStop(0, css(c, 0.1));
      g.addColorStop(1, css(c, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    });
    if (phone) gliding = drawPhone(dt);
    else {
      if (sidebar && W >= 860) { left = 212 * u; drawSidebar(left - 6 * u); left += 2 * u; }
      var py = drawPanel(left);
      gliding = drawTiles(left + 4 * u, 42 * u, W - left - 8 * u, py - 46 * u, dt);
      bar = drawToolbar(left);
      if (menu) drawMenu(bar);
    }
    ctx.restore();
    round(0.5, 0.5, W - 1, H - 1, (phone ? 24 : 14) * u);
    ctx.strokeStyle = ui.edge; ctx.lineWidth = 1; ctx.stroke();
    return gliding;
  }

  // ---- using it ----

  function seek(s) { t = clamp(s, 0, DUR - 0.01); dirty = true; tell(); }
  function toggle() { playing = !playing; dirty = true; tell(); }
  function tell() {
    canvas.setAttribute('aria-valuenow', Math.floor(t));
    canvas.setAttribute('aria-valuetext', minutes(t) + ' / ' + minutes(DUR));
  }
  function local(e) {
    var r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function onLine(p) { return !menu && line && p[0] >= line[0] - 6 && p[0] <= line[0] + line[2] + 6 && p[1] >= line[1] - 8 && p[1] <= line[1] + line[3] + 4; }
  function under(p) {
    for (var i = hits.length - 1; i >= 0; i--) {
      var h = hits[i];
      if (p[0] >= h[0] && p[0] <= h[0] + h[2] && p[1] >= h[1] && p[1] <= h[1] + h[3]) return h[4];
    }
    return null;
  }

  var tap = { camera: null, time: 0 };
  canvas.addEventListener('pointerdown', function (e) {
    var p = local(e);
    if (!onLine(p)) return;
    scrubbing = true;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    seek((p[0] - line[0]) / line[2] * DUR);
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = local(e);
    if (scrubbing) { seek((p[0] - line[0]) / line[2] * DUR); return; }
    var act = under(p);
    canvas.style.cursor = onLine(p) ? 'ew-resize' : (typeof act === 'function' ? 'pointer' : 'default');
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { canvas.addEventListener(n, function () { setTimeout(function () { scrubbing = false; }); }); });
  canvas.addEventListener('click', function (e) {
    var p = local(e), act = under(p);
    if (scrubbing || onLine(p) || !act) return;
    if (typeof act === 'function') act();
    else {  // twice on a camera makes it big, twice again puts it back
      var again = tap.camera === act.camera && e.timeStamp - tap.time < 400;
      tap = { camera: again ? null : act.camera, time: e.timeStamp };
      if (again) big = big ? null : act.camera;
    }
    dirty = true;
  });
  canvas.addEventListener('keydown', function (e) {
    if (e.key === ' ') toggle();
    else if (e.key === 'ArrowLeft') seek(t - 5);
    else if (e.key === 'ArrowRight') seek(t + 5);
    else return;
    e.preventDefault();
  });

  function recolor() { sampleColors(); dirty = true; }
  document.addEventListener('omt:render', recolor);
  document.addEventListener('omt:grain', recolor);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);
  document.addEventListener('omt:motion', function () { playing = moves(); dirty = true; });
  if (window.IntersectionObserver) new IntersectionObserver(function (e) { inView = e[0].isIntersecting; }).observe(canvas);
  window.addEventListener('resize', resize);

  var last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!inView || document.hidden || (now - last < 30 && !dirty)) return;  // about 30 pictures a second, like the car's
    var dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    if (playing && !scrubbing) { t += dt * SPEEDS[rate]; if (t >= DUR) t = 0; dirty = true; }
    if (dirty) dirty = draw(dt);
  }

  sampleColors();
  resize();
  tell();
  requestAnimationFrame(frame);
})();
