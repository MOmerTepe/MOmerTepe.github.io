// The site's palette and grain. Everything is derived from the five colors and
// the few numbers in the palette block at the top of site.css:
//   .ribbon  the animated gradient (one WebGL fragment shader); on the first
//            visit it fills the screen, then settles into its place
//   .field   color drifting through the page background
//   .bars    static color bars behind the selected projects
//   body     faint grain on the page itself
// The color list is a ring. On dark pages it starts at the dark color; on light
// pages it is walked backwards from the pale one. Both ends of the list are
// therefore always the page background, and the gradient fades into it.
// Tune it live with the debug panel: add ?debug to any URL, or press Shift+D.
(function () {
  'use strict';

  var STORE = 'omt-grain-v1';   // saved settings plus the CSS they produce
  var DEBUG = 'omt-debug';      // panel left open on this device
  var TAU = Math.PI * 2;
  var SLOT = 1.54;              // .ribbon is this many bands tall (see site.css)
  var STILL = 4.6;              // phase of the first frame, and of the still one
  var NUMBERS = ['grain-size', 'grain-spread', 'grain-page', 'field', 'band', 'curve', 'wave'];
  var root = document.documentElement;

  // the head script (and the switch in the footer) decides whether things move
  function motion() { return root.classList.contains('move'); }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // ---- color: sRGB hex <-> OKLab, WCAG contrast ----
  function toLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function toGamma(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
  function linear(hex) {
    return [1, 3, 5].map(function (i) { return toLinear(parseInt(hex.substr(i, 2), 16) / 255); });
  }
  function lab(hex) {
    var c = linear(hex);
    var l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
    var m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
    var s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  }
  function rgb(c) {  // OKLab -> [0..255] sRGB
    var l = Math.pow(c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2], 3);
    var m = Math.pow(c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2], 3);
    var s = Math.pow(c[0] - 0.0894841775 * c[1] - 1.2914855480 * c[2], 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
      .map(function (v) { return Math.round(255 * toGamma(clamp(v, 0, 1))); });
  }
  function hex(c) {
    return '#' + rgb(c).map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join('').toUpperCase();
  }
  function mix(a, b, k) { return a.map(function (v, i) { return v + (b[i] - v) * k; }); }
  function chroma(c) { return Math.sqrt(c[1] * c[1] + c[2] * c[2]); }
  function contrast(a, b) {
    var y = [a, b].map(function (h) {
      var c = linear(h);
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05;
    });
    return Math.max(y[0], y[1]) / Math.min(y[0], y[1]);
  }
  function best(bg, options) {
    return options.reduce(function (a, b) { return contrast(bg, b) > contrast(bg, a) ? b : a; });
  }

  function inkOn(color, inks) {  // black and white only if neither ink reads
    var pick = best(color, inks);
    return contrast(color, pick) >= 4.5 ? pick : best(color, ['#000000', '#FFFFFF']);
  }

  // ---- roles: paper, inks and accents for any five colors ----
  function derive(colors) {
    var labs = colors.map(lab), k = 0, d = 0;
    labs.forEach(function (c, i) { if (c[0] > labs[k][0]) k = i; if (c[0] < labs[d][0]) d = i; });

    // the light page is the palest color, lifted if the list has nothing pale
    var pale = labs[k], day = colors[k];
    if (pale[0] < 0.92 || chroma(pale) > 0.06) {
      var tint = Math.min(1, 0.03 / (chroma(pale) || 1));
      day = hex([Math.max(pale[0], 0.95), pale[1] * tint, pale[2] * tint]);
    }
    var night = colors[0], dark = colors[d];

    function ink(bg, first) { return contrast(bg, first) >= 7 ? first : best(bg, [day, dark, '#FFFFFF', '#000000']); }
    function accent(bg, text) {  // the most vivid color that still reads as text
      var pick = null, score = 0, vivid = 0;
      colors.forEach(function (c, i) {
        var s = chroma(labs[i]) * Math.min(contrast(bg, c), 9);
        if (contrast(bg, c) >= 4.5 && chroma(labs[i]) > 0.05 && s > score) { pick = c; score = s; }
        if (chroma(labs[i]) > chroma(labs[vivid])) vivid = i;
      });
      for (var m = 0.1; !pick && m <= 1; m += 0.1) {
        var c = hex(mix(labs[vivid], lab(text), m));
        if (contrast(bg, c) >= 4.5) pick = c;
      }
      return pick || text;
    }

    var nightInk = ink(night, day), dayInk = ink(day, dark);
    var dayRing = [day];
    for (var i = 1; i < 5; i++) dayRing.push(colors[(k - i + 5) % 5]);
    dayRing.push(day);

    return {
      night: night, nightInk: nightInk, nightAccent: accent(night, nightInk),
      day: day, dayInk: dayInk, dayAccent: accent(day, dayInk),
      dayRing: dayRing, nightRing: colors.concat(night),
      inks: [day, dark]
    };
  }

  // the palette block of site.css, for the page and for "copy css"
  function block(s) {
    var r = derive(s.colors), out = [];
    s.colors.forEach(function (c, i) { out.push(['--c' + (i + 1), c]); });
    out.push(['--night', r.night], ['--night-ink', r.nightInk], ['--night-accent', r.nightAccent]);
    out.push(['--day', r.day], ['--day-ink', r.dayInk], ['--day-accent', r.dayAccent]);
    for (var i = 1; i < 5; i++) {
      out.push(['--bar-ink-' + i, 'light-dark(' + inkOn(r.dayRing[i], r.inks) + ', ' + inkOn(r.nightRing[i], r.inks) + ')']);
    }
    NUMBERS.forEach(function (n) { out.push(['--' + n, String(s[n])]); });
    return out;
  }

  // ---- settings: the stylesheet's values, then whatever this device saved ----
  function readSheet() {
    var cs = getComputedStyle(root), s = { colors: [] };
    for (var i = 1; i < 6; i++) s.colors.push(cs.getPropertyValue('--c' + i).trim().toUpperCase());
    NUMBERS.forEach(function (n) { s[n] = parseFloat(cs.getPropertyValue('--' + n)); });
    return s;
  }
  function valid(s) {
    return !!s && Array.isArray(s.colors) && s.colors.length === 5 &&
      s.colors.every(function (c) { return /^#[0-9a-f]{6}$/i.test(c); }) &&
      NUMBERS.every(function (n) { return typeof s[n] === 'number' && isFinite(s[n]); });
  }
  function copy(s) { return JSON.parse(JSON.stringify(s)); }

  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch (e) {}
  // the head script may already have applied the saved block; read under it
  if (saved) {
    Array.from(root.style).forEach(function (n) { if (n.slice(0, 2) === '--') root.style.removeProperty(n); });
  }
  var sheet = readSheet();
  if (saved) saved.settings = Object.assign(copy(sheet), saved.settings);  // saved before a setting existed
  var now = saved && valid(saved.settings) ? saved.settings : copy(sheet);

  function applyVars() {
    block(now).forEach(function (v) { root.style.setProperty(v[0], v[1]); });
  }

  // ---- theme ----
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  function isDark() {
    var cs = root.style.colorScheme;
    return cs === 'dark' || (cs !== 'light' && darkQuery.matches);
  }

  var ring = [], lut = null;     // current color list in OKLab, and 1024 steps of it
  function buildRing() {
    var r = derive(now.colors);
    ring = (isDark() ? r.nightRing : r.dayRing).map(lab);
    lut = new Uint32Array(1024);
    for (var i = 0; i < 1024; i++) {
      var t = i / 1023 * 5, k = Math.min(4, Math.floor(t));
      lut[i] = pack(rgb(mix(ring[k], ring[k + 1], t - k)));
    }
  }
  function pack(c) { return (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0; }

  // one grain is a whole number of device pixels, so it never blurs
  function grainPx() {
    var dpr = window.devicePixelRatio || 1;
    return Math.max(1, Math.round(now['grain-size'] * dpr)) / dpr;
  }
  function random(seed) {  // mulberry32; same seed, same grain
    return function () {
      seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function fit(canvas, w, h) {  // one canvas pixel per grain, scaled up crisply
    var g = grainPx();
    canvas.width = Math.max(1, Math.ceil(w / g));
    canvas.height = Math.max(1, Math.ceil(h / g));
    canvas.style.width = canvas.width * g + 'px';
    canvas.style.height = canvas.height * g + 'px';
    return g;
  }

  // Software twin of the shader, for things that never move.
  // place(x, y, noise) returns a spot in the color list; 0 and 1 are the page.
  function paint(canvas, place, seed) {
    var w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d');
    var img = ctx.createImageData(w, h), px = new Uint32Array(img.data.buffer), rnd = random(seed);
    for (var y = 0, i = 0; y < h; y++) {
      for (var x = 0; x < w; x++, i++) {
        var t = place(x, y, rnd() + rnd() - 1);
        if (t > 0 && t < 1) px[i] = lut[t * 1023 | 0];
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---- page: grain in the background's own neighboring color, never grey ----
  function paintPage() {
    var N = 360, g = grainPx(), amount = now['grain-page'];
    if (!amount) { document.body.style.backgroundImage = ''; return; }
    var bg = ring[0], a = ring[1], b = ring[4];
    function apart(c) { return (chroma(c) < 0.02 ? 9 : 0) + Math.abs(Math.atan2(c[1] * bg[2] - c[2] * bg[1], c[1] * bg[1] + c[2] * bg[2])); }
    var tint = apart(a) < apart(b) ? a : b, shades = [];
    for (var i = 0; i < 16; i++) shades.push(pack(rgb(mix(bg, tint, amount * 0.32 * Math.pow(i / 15, 3)))));
    var tile = document.createElement('canvas');
    tile.width = tile.height = N;
    var ctx = tile.getContext('2d'), img = ctx.createImageData(N, N), px = new Uint32Array(img.data.buffer), rnd = random(77);
    for (i = 0; i < px.length; i++) px[i] = shades[rnd() * 16 | 0];
    ctx.putImageData(img, 0, 0);
    document.body.style.backgroundImage = 'url(' + tile.toDataURL() + ')';
    document.body.style.backgroundSize = N * g + 'px';
  }

  // ---- bars: the color list run down the page, each row in its data-bar color (1-4) ----
  var bars = document.querySelector('.bars'), barsCanvas = null;
  function paintBars() {
    if (!bars) return;
    var rows = bars.querySelectorAll('.repo-row');
    if (!rows.length) return;
    if (!barsCanvas) {
      barsCanvas = document.createElement('canvas');
      barsCanvas.setAttribute('aria-hidden', 'true');
      bars.insertBefore(barsCanvas, bars.firstChild);
    }
    var top = bars.getBoundingClientRect().top, bleed = 34;
    var edges = [], color = [0];
    for (var i = 0; i < rows.length; i++) {
      edges.push(rows[i].getBoundingClientRect().top - top + bleed);
      color.push(+rows[i].getAttribute('data-bar') || Math.min(i + 1, 4));
    }
    edges.push(rows[rows.length - 1].getBoundingClientRect().bottom - top + bleed);
    barsCanvas.style.top = -bleed + 'px';
    var g = fit(barsCanvas, bars.clientWidth, edges[edges.length - 1] + bleed);
    var spread = 14 + 44 * now['grain-spread'], last = edges.length - 1;
    paint(barsCanvas, function (x, y, n) {
      var at = y * g + n * spread, k = 0;
      while (k <= last && at > edges[k]) k++;
      if (k === 0 || k > last) return 0;
      return (color[k] + n * n * n * 0.16) / 5;
    }, 5);
  }

  // One triangle over the whole canvas and a fragment shader. Null if WebGL is missing.
  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var HASH = 'float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}';
  function shader(canvas, frag, names) {
    var gl = canvas.getContext('webgl', { antialias: false, depth: false, premultipliedAlpha: true });
    if (!gl) return null;
    var prog = gl.createProgram(), loc = {};
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
    });
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var p = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    names.forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    return { gl: gl, loc: loc };
  }

  // ---- ribbon: shape first, grain moves the shape's number, color last ----
  var FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;uniform float uMid,uBand,uAmp,uLen,uPhase,uSpread,uRoom,uRow,uPullX,uPull;uniform vec3 uRing[6];',
    HASH,
    'void main(){',
    '  vec2 c=floor(gl_FragCoord.xy);vec2 p=vec2(c.x+.5,uRes.y-c.y-.5);',
    // shape: one big wave and one smaller, faster wave
    '  float x=6.2831853*p.x/uLen;',
    '  float big=sin(x-uPhase),small=sin(x*2.3-uPhase*1.7+1.3);',
    '  float mid=uMid+uAmp*(.8*big+.2*small),band=uBand*(1.+.12*small);',
    // it leans a little toward the mouse
    '  float near=(p.x-uPullX)/(uBand*.9);mid+=uPull*exp(-near*near);',
    // near the text above and below, the band thins instead of running under it
    '  float soft=uBand*.14;',
    '  float d=mid-band*.5-(uMid-uRoom);float top=uMid-uRoom+.5*(d+sqrt(d*d+soft*soft));',
    '  d=uMid+uRoom-(mid+band*.5);float end=uMid+uRoom-.5*(d+sqrt(d*d+soft*soft));',
    '  float t=(p.y-top)/(end-top);',
    // surface: each grain picks a color from a little way up or down the list
    '  vec2 s=vec2(c.x,p.y-.5+uRow);t+=(hash(s)+hash(s+vec2(37.7,113.3))-1.)*uSpread;',
    '  if(t<=0.||t>=1.){gl_FragColor=vec4(0.);return;}',
    // color: OKLab between neighbors, then to sRGB
    '  vec3 k=uRing[0];t*=5.;',
    '  for(int i=0;i<5;i++)k=mix(k,uRing[i+1],clamp(t-float(i),0.,1.));',
    '  vec3 m=vec3(k.x+.3963377774*k.y+.2158037573*k.z,k.x-.1055613458*k.y-.0638541728*k.z,k.x-.0894841775*k.y-1.291485548*k.z);',
    '  m=m*m*m;',
    '  vec3 r=clamp(vec3(4.0767416621*m.x-3.3077115913*m.y+.2309699292*m.z,-1.2684380046*m.x+2.6097574011*m.y-.3413193965*m.z,-.0041960863*m.x-.7034186147*m.y+1.707614701*m.z),0.,1.);',
    '  gl_FragColor=vec4(mix(r*12.92,1.055*pow(r,vec3(1./2.4))-.055,step(.0031308,r)),1.);',
    '}'
  ].join('\n');

  if (saved && valid(saved.settings)) applyVars();
  buildRing();

  var slot = document.querySelector('.ribbon');
  var ribbon = slot && (function () {
    var canvas, gl, loc, shape, phase = STILL, last = 0, raf = 0, inView = true;
    var opening = 0;                          // when the opening began, 0 if it isn't playing
    try { if (motion()) phase = parseFloat(sessionStorage.getItem('omt-wave')) || STILL; } catch (e) {}
    var mouse = null, pull = 0, pullX = 0;    // mouse in page coordinates, and the lean it causes

    function start() {
      canvas = document.createElement('canvas');
      slot.textContent = '';
      slot.appendChild(canvas);
      var s = shader(canvas, FRAG, ['uRes', 'uMid', 'uBand', 'uAmp', 'uLen', 'uPhase', 'uSpread', 'uRoom', 'uRow', 'uPullX', 'uPull', 'uRing']);
      if (!s) {
        // a used canvas can't switch to 2d, so the still fallback needs a new one
        gl = null;
        slot.replaceChild(document.createElement('canvas'), canvas);
        canvas = slot.firstChild;
        return;
      }
      gl = s.gl;
      loc = s.loc;
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); land(); cancelAnimationFrame(raf); raf = 0; });
      canvas.addEventListener('webglcontextrestored', function () { start(); layout(); });
    }

    // The slot in the page layout decides where the band sits, so the text
    // above and below it always lies on the plain background.
    function layout() {
      var w = slot.clientWidth, h = slot.clientHeight;
      if (!w || !h || opening) return;
      var band = h / SLOT, amp = band * now.curve, spread = now['grain-spread'];
      var bleed = Math.ceil(band * spread);
      canvas.style.position = '';
      canvas.style.top = -bleed + 'px';
      var g = fit(canvas, w, h + bleed * 2);
      shape = {
        mid: (h / 2 + bleed) / g, band: band / g, amp: amp / g, spread: spread,
        room: (h / 2 - band * spread * 0.7) / g,
        len: Math.max(w * 1.7, band * 2.4) / g,
        row: Math.round((slot.getBoundingClientRect().top + window.scrollY - bleed) / g)
      };
      draw();
      wake();
    }

    // ---- the opening: color fills the screen from below, waits a moment behind
    // the name, then settles into the slot. The same grains are used all the way.
    var RISE = 850, HOLD = 1150, LAND = 2200;
    function openingShape(ms) {
      var W = root.clientWidth, H = window.innerHeight, g = grainPx();
      var rise = 1 - Math.pow(1 - clamp(ms / RISE, 0, 1), 3);
      var k = clamp((ms - HOLD) / (LAND - HOLD), 0, 1);
      k = k * k * k * (k * (k * 6 - 15) + 10);
      if (canvas.width !== Math.ceil(W / g) || canvas.height !== Math.ceil(H / g)) fit(canvas, W, H);
      canvas.style.position = 'fixed';
      canvas.style.top = '0';
      var full = { mid: H * (0.7 + 1.25 * (1 - rise)) / g, band: H * 1.2 / g, amp: H * 0.07 / g, spread: 0.24, room: H * 3 / g, len: Math.max(W * 1.7, H) / g };
      var s = { row: 0 };
      Object.keys(full).forEach(function (n) { s[n] = full[n] + (shape[n] - full[n]) * k; });
      s.mid = full.mid + (shape.mid + shape.row - full.mid) * k;
      return s;
    }
    function open() {
      if (!gl || !shape || !motion() || window.scrollY > 4) { land(); return; }
      root.classList.add('opening');
      opening = performance.now();
      ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(function (n) { window.addEventListener(n, land, { passive: true }); });
      window.addEventListener('resize', land);
      draw();
      wake();
    }
    function show() {  // the rest of the page arrives while the ribbon is still settling
      if (!root.classList.contains('opening')) return;
      root.classList.remove('opening');
      root.classList.add('opened');
      setTimeout(function () { root.classList.remove('opened'); }, 1200);
    }
    function land() {
      show();
      if (!opening) return;
      opening = 0;
      ['pointerdown', 'keydown', 'wheel', 'touchmove', 'resize'].forEach(function (n) { window.removeEventListener(n, land); });
      layout();
    }

    function draw() {
      if (!shape) return;
      var at = opening ? openingShape(performance.now() - opening) : shape;
      if (!gl) {
        paint(canvas, function (x, y, n) {
          var a = TAU * (x + 0.5) / shape.len, small = Math.sin(a * 2.3 - phase * 1.7 + 1.3);
          var mid = shape.mid + shape.amp * (0.8 * Math.sin(a - phase) + 0.2 * small);
          var half = shape.band * (1 + 0.12 * small) / 2, soft = shape.band * 0.14;
          var d = mid - half - (shape.mid - shape.room), top = shape.mid - shape.room + (d + Math.sqrt(d * d + soft * soft)) / 2;
          d = shape.mid + shape.room - (mid + half);
          var end = shape.mid + shape.room - (d + Math.sqrt(d * d + soft * soft)) / 2;
          return (y - top) / (end - top) + n * shape.spread;
        }, 11);
        return;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform1f(loc.uMid, at.mid);
      gl.uniform1f(loc.uBand, at.band);
      gl.uniform1f(loc.uAmp, at.amp);
      gl.uniform1f(loc.uLen, at.len);
      gl.uniform1f(loc.uPhase, phase);
      gl.uniform1f(loc.uSpread, at.spread);
      gl.uniform1f(loc.uRoom, at.room);
      gl.uniform1f(loc.uRow, at.row);
      gl.uniform1f(loc.uPullX, pullX);
      gl.uniform1f(loc.uPull, opening ? 0 : pull);
      gl.uniform3fv(loc.uRing, [].concat.apply([], ring));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // where the mouse wants the band: a short lean, only when it is close
    function lean(dt) {
      var goal = 0;
      if (mouse) {
        var g = grainPx(), dy = mouse[1] / g - shape.row - shape.mid;
        if (Math.abs(dy) < shape.band * 1.1) {
          if (Math.abs(pull) < 0.5) pullX = mouse[0] / g;
          pullX += (mouse[0] / g - pullX) * (1 - Math.exp(-dt * 5));
          goal = clamp(dy, -shape.band * 0.6, shape.band * 0.6) * 0.3;
        }
      }
      pull += (goal - pull) * (1 - Math.exp(-dt * 3));
    }

    function moving() { return gl && !gl.isContextLost() && (inView || opening) && !document.hidden && motion(); }
    function frame(time) {
      raf = 0;
      if (!moving()) return;
      // both waves line up again after ten big ones, so the phase stays small
      var dt = clamp((time - last) / 1000, 0, 0.1), ms = opening ? time - opening : 0;
      phase = (phase + TAU * dt / now.wave * (ms ? 2.2 : 1)) % (TAU * 10);
      last = time;
      if (ms > HOLD + (LAND - HOLD) * 0.7) show();
      if (ms > LAND) land();
      else { lean(dt); draw(); }
      raf = requestAnimationFrame(frame);
    }
    function wake() {
      if (raf || !moving()) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    start();
    new ResizeObserver(layout).observe(slot);
    new IntersectionObserver(function (e) { inView = e[e.length - 1].isIntersecting; wake(); }, { rootMargin: '15%' }).observe(slot);
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('omt:motion', function () { if (!motion()) land(); wake(); });
    // the next page picks the wave up where this one left it
    window.addEventListener('pagehide', function () {
      try { sessionStorage.setItem('omt-wave', phase); } catch (e) {}
    });
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse') mouse = [e.clientX, e.clientY + window.scrollY];
    }, { passive: true });
    root.addEventListener('mouseleave', function () { mouse = null; });
    if (root.classList.contains('opening')) {
      layout();
      // too late to be an opening: the page was slow, or loaded in a background tab
      if (performance.now() > 3000 || document.hidden) land(); else open();
    }
    return { layout: layout, open: function () { window.scrollTo(0, 0); open(); } };
  })();

  // ---- field: two wide drifts of color behind the page, thin enough to read on.
  // Each grain keeps its place and fades in as a drift passes over it. Scrolling
  // moves the drifts along. The pale color is left out: it would read as grey.
  var FIELD = [
    'precision highp float;',
    'uniform vec2 uRes;uniform float uTime,uScroll,uAmount;uniform vec3 uA,uB;',
    HASH,
    'void main(){',
    '  vec2 c=floor(gl_FragCoord.xy),p=vec2(c.x,uRes.y-c.y)/max(uRes.x,uRes.y);',
    '  float a=.5+.5*sin(p.x*2.6+p.y*3.4+.8*sin(p.x*3.1-uTime)+uTime+uScroll);',
    '  float b=.5+.5*sin(p.x*3.3-p.y*2.9+.8*sin(p.y*3.7+uTime)-uTime+uScroll*1.4+2.4);',
    '  float h=hash(c+vec2(911.,17.)),on=smoothstep(0.,.03,a*a*a*uAmount-h);',
    '  vec3 k=uA;',
    '  if(on<=0.){on=smoothstep(0.,.03,b*b*b*uAmount-1.+h);k=uB;}',
    '  gl_FragColor=vec4(k,1.)*on*.32;',
    '}'
  ].join('\n');
  var field = document.querySelector('.ribbon') && (function () {
    var canvas = document.createElement('canvas'), s = null, time = 2, scroll = 0, last = 0, raf = 0;
    canvas.className = 'field';
    canvas.setAttribute('aria-hidden', 'true');

    function start() { s = shader(canvas, FIELD, ['uRes', 'uTime', 'uScroll', 'uAmount', 'uA', 'uB']); }
    function layout() {
      canvas.hidden = !now.field;
      if (!s || !now.field) return;
      fit(canvas, root.clientWidth, window.innerHeight);
      draw();
      wake();
    }
    function draw() {
      if (!s || s.gl.isContextLost()) return;
      var gl = s.gl, loc = s.loc, one = function (v) { return v / 255; };
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform1f(loc.uTime, time);
      gl.uniform1f(loc.uScroll, scroll);
      gl.uniform1f(loc.uAmount, now.field * 0.32);
      gl.uniform3fv(loc.uA, rgb(ring[1]).map(one));
      gl.uniform3fv(loc.uB, rgb(ring[3]).map(one));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function frame(t) {
      raf = 0;
      if (!s || !now.field || document.hidden || !motion()) return;
      raf = requestAnimationFrame(frame);
      if (t - last < 40) return;  // slow enough that 24 frames a second is plenty
      var dt = clamp((t - last) / 1000, 0, 0.1);
      last = t;
      time = (time + dt * TAU / 45) % TAU;
      scroll += (window.scrollY / window.innerHeight * 0.9 - scroll) * (1 - Math.exp(-dt * 6));
      draw();
    }
    function wake() { if (!raf) raf = requestAnimationFrame(frame); }

    start();
    if (!s) return { layout: function () {} };
    document.body.appendChild(canvas);
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', function () { start(); layout(); });
    window.addEventListener('resize', layout);
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('omt:motion', wake);
    layout();
    return { layout: layout };
  })();

  // ---- repaint when colors, theme, size or zoom change ----
  var queued = 0;
  function repaint() {
    if (queued) return;
    queued = requestAnimationFrame(function () {
      queued = 0;
      buildRing();
      paintPage();
      paintBars();
      if (ribbon) ribbon.layout();
      if (field) field.layout();
      document.dispatchEvent(new CustomEvent('omt:grain'));
    });
  }

  paintPage();
  paintBars();
  if (bars) new ResizeObserver(paintBars).observe(bars);

  var wasDark = isDark();
  function themeMayHaveChanged() { if (isDark() !== wasDark) { wasDark = !wasDark; repaint(); } }
  new MutationObserver(themeMayHaveChanged).observe(root, { attributes: true, attributeFilter: ['style'] });
  darkQuery.addEventListener('change', themeMayHaveChanged);
  var ratio = window.devicePixelRatio;
  window.addEventListener('resize', function () {
    if (window.devicePixelRatio !== ratio) { ratio = window.devicePixelRatio; repaint(); }
  });

  // ---- settings API for the debug panel, which only loads when asked for ----
  window.omtGrain = {
    get: function () { return copy(now); },
    set: function (changes) {
      var next = copy(now);
      Object.keys(changes).forEach(function (k) { next[k] = changes[k]; });
      if (!valid(next)) return false;
      now = next;
      applyVars();
      var css = block(now).map(function (v) { return v.join(':'); }).join(';');
      try { localStorage.setItem(STORE, JSON.stringify({ settings: now, css: css })); } catch (e) {}
      repaint();
      return true;
    },
    reset: function () {
      block(now).forEach(function (v) { root.style.removeProperty(v[0]); });
      try { localStorage.removeItem(STORE); } catch (e) {}
      now = copy(sheet);
      repaint();
    },
    css: function () {
      return ':root {\n' + block(now).map(function (v) { return '  ' + v.join(': ') + ';'; }).join('\n') + '\n}';
    },
    ink: function (color) { return inkOn(color, derive(now.colors).inks); },
    open: ribbon && ribbon.open,
    paint: paint,
    fit: fit,
    // spots in the list for a stack of plain colors, for the panel's swatches
    withColors: function (colors, draw) {
      var keep = lut, labs = colors.map(lab);
      lut = new Uint32Array(1024);
      for (var i = 0; i < 1024; i++) {
        var t = i / 1023 * (labs.length - 1), k = Math.min(labs.length - 2, Math.floor(t));
        lut[i] = pack(rgb(mix(labs[k], labs[k + 1], t - k)));
      }
      draw();
      lut = keep;
    }
  };

  var version = (document.currentScript && document.currentScript.src.split('?')[1]) || '';
  function togglePanel() {
    if (window.omtDebug) { window.omtDebug.toggle(); return; }
    if (document.querySelector('script[data-debug]')) return;
    var s = document.createElement('script');
    s.src = '/assets/debug.js?' + version;
    s.setAttribute('data-debug', '');
    document.head.appendChild(s);
  }
  document.addEventListener('keydown', function (e) {
    if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.code !== 'KeyD') return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    togglePanel();
  });
  var asked = new URLSearchParams(location.search).has('debug');
  try { asked = asked || localStorage.getItem(DEBUG) === '1'; } catch (e) {}
  if (asked) togglePanel();
})();
