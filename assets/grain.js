// The site's palette and grain. Everything is derived from the five colors and
// the few numbers in the palette block at the top of site.css:
//   .ribbon  the animated gradient (one WebGL fragment shader)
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
  var NUMBERS = ['grain-size', 'grain-spread', 'grain-page', 'band', 'curve', 'wave'];
  var root = document.documentElement;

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
  var now = saved && valid(saved.settings) ? saved.settings : copy(sheet);

  function applyVars() {
    block(now).forEach(function (v) { root.style.setProperty(v[0], v[1]); });
  }

  // ---- theme ----
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var stillQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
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

  // ---- ribbon: shape first, grain moves the shape's number, color last ----
  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;uniform float uMid,uBand,uAmp,uLen,uPhase,uSpread,uRoom;uniform vec3 uRing[6];',
    'float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}',
    'void main(){',
    '  vec2 c=floor(gl_FragCoord.xy);vec2 p=vec2(c.x+.5,uRes.y-c.y-.5);',
    // shape: one big wave and one smaller, faster wave
    '  float x=6.2831853*p.x/uLen;',
    '  float big=sin(x-uPhase),small=sin(x*2.3-uPhase*1.7+1.3);',
    '  float mid=uMid+uAmp*(.8*big+.2*small),band=uBand*(1.+.12*small);',
    // near the text above and below, the band thins instead of running under it
    '  float soft=uBand*.14;',
    '  float d=mid-band*.5-(uMid-uRoom);float top=uMid-uRoom+.5*(d+sqrt(d*d+soft*soft));',
    '  d=uMid+uRoom-(mid+band*.5);float end=uMid+uRoom-.5*(d+sqrt(d*d+soft*soft));',
    '  float t=(p.y-top)/(end-top);',
    // surface: each grain picks a color from a little way up or down the list
    '  t+=(hash(c)+hash(c+vec2(37.7,113.3))-1.)*uSpread;',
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

  var slot = document.querySelector('.ribbon');
  var ribbon = slot && (function () {
    var canvas, gl, loc, shape, phase = STILL, last = 0, raf = 0, inView = true;

    function start() {
      canvas = document.createElement('canvas');
      slot.textContent = '';
      slot.appendChild(canvas);
      gl = canvas.getContext('webgl', { antialias: false, depth: false, premultipliedAlpha: true });
      if (!gl) return;
      var prog = gl.createProgram();
      [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(function (s) {
        var sh = gl.createShader(s[0]);
        gl.shaderSource(sh, s[1]);
        gl.compileShader(sh);
        gl.attachShader(prog, sh);
      });
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        // a used canvas can't switch to 2d, so the still fallback needs a new one
        gl = null;
        slot.replaceChild(document.createElement('canvas'), canvas);
        canvas = slot.firstChild;
        return;
      }
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var p = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      loc = {};
      ['uRes', 'uMid', 'uBand', 'uAmp', 'uLen', 'uPhase', 'uSpread', 'uRoom', 'uRing'].forEach(function (n) {
        loc[n] = gl.getUniformLocation(prog, n);
      });
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
      canvas.addEventListener('webglcontextrestored', function () { start(); layout(); });
    }

    // The slot in the page layout decides where the band sits, so the text
    // above and below it always lies on the plain background.
    function layout() {
      var w = slot.clientWidth, h = slot.clientHeight;
      if (!w || !h) return;
      var band = h / SLOT, amp = band * now.curve, spread = now['grain-spread'];
      var bleed = Math.ceil(band * spread);
      canvas.style.top = -bleed + 'px';
      var g = fit(canvas, w, h + bleed * 2);
      shape = {
        mid: (h / 2 + bleed) / g, band: band / g, amp: amp / g, spread: spread,
        room: (h / 2 - band * spread * 0.7) / g,
        len: Math.max(w * 1.7, band * 2.4) / g
      };
      draw();
      wake();
    }

    function draw() {
      if (!shape) return;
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
      gl.uniform1f(loc.uMid, shape.mid);
      gl.uniform1f(loc.uBand, shape.band);
      gl.uniform1f(loc.uAmp, shape.amp);
      gl.uniform1f(loc.uLen, shape.len);
      gl.uniform1f(loc.uPhase, phase);
      gl.uniform1f(loc.uSpread, shape.spread);
      gl.uniform1f(loc.uRoom, shape.room);
      gl.uniform3fv(loc.uRing, [].concat.apply([], ring));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function moving() { return gl && !gl.isContextLost() && inView && !document.hidden && !stillQuery.matches; }
    function frame(time) {
      raf = 0;
      if (!moving()) return;
      // both waves line up again after ten big ones, so the phase stays small
      phase = (phase + TAU * clamp((time - last) / 1000, 0, 0.1) / now.wave) % (TAU * 10);
      last = time;
      draw();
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
    stillQuery.addEventListener('change', function () { if (stillQuery.matches) { phase = STILL; draw(); } wake(); });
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
      document.dispatchEvent(new CustomEvent('omt:grain'));
    });
  }

  if (saved && valid(saved.settings)) applyVars();
  buildRing();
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
