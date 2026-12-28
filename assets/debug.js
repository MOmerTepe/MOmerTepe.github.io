// Debug panel for the palette and grain. Loaded by grain.js on ?debug or
// Shift+D, never for ordinary visitors. Changes are saved on this device only;
// "copy css" gives the block to paste over the one at the top of site.css.
(function () {
  'use strict';

  var grain = window.omtGrain;
  if (!grain || window.omtDebug) return;

  var PRESETS = {
    complementary: ['#07080F', '#1F4BFF', '#FFF0DC', '#FF8F2B', '#E8382C'],
    monochromatic: ['#050817', '#0B1F86', '#1F4BFF', '#8DB0FF', '#EDF2FF'],
    analogous: ['#22050A', '#8A1220', '#E8382C', '#FF8F2B', '#FFDDB0'],
    accent: ['#07080F', '#1B0809', '#8E1C18', '#FF4A30', '#5A1211']
  };
  var SLIDERS = [
    ['band', 'ribbon height', 0.2, 0.7, 0.01, function (v) { return Math.round(v * 100) + '%'; }],
    ['curve', 'curve', 0, 0.6, 0.01, function (v) { return Math.round(v * 100) + '%'; }],
    ['wave', 'one wave', 3, 30, 0.5, function (v) { return v + ' s'; }],
    ['grain-size', 'grain width', 0.5, 5, 0.5, function (v) { return v + ' px'; }],
    ['grain-spread', 'grain scatter', 0, 0.6, 0.01, function (v) { return Math.round(v * 100) + '%'; }],
    ['grain-page', 'grain on the page', 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%'; }],
    ['field', 'color drift', 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%'; }]
  ];
  var ROLES = ['first and last', 'second', 'third', 'fourth', 'fifth'];

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }

  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/assets/debug.css?' + (document.currentScript.src.split('?')[1] || '');
  document.head.appendChild(link);

  var canvas = el('canvas', { 'aria-hidden': 'true' });
  var swatches = el('div', { 'class': 'dbg-swatches' }, [canvas]);
  var rows = ROLES.map(function (role, i) {
    var text = el('input', { id: 'dbg-hex-' + i, 'class': 'dbg-hex', type: 'text', maxlength: '7', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Hex, ' + role + ' color' });
    var picker = el('input', { id: 'dbg-color-' + i, 'class': 'dbg-color', type: 'color', 'aria-label': 'Pick the ' + role + ' color' });
    var row = el('div', { 'class': 'dbg-row' }, [text, el('label', { 'class': 'dbg-role', 'for': 'dbg-color-' + i, text: role }), picker]);
    function change(value) {
      var colors = grain.get().colors;
      colors[i] = value.toUpperCase();
      grain.set({ colors: colors });
      sync(text);
    }
    picker.addEventListener('input', function () { change(picker.value); });
    text.addEventListener('input', function () {
      var v = text.value.trim().replace(/^#?/, '#');
      if (/^#[0-9a-f]{3}$/i.test(v)) v = v.replace(/[0-9a-f]/gi, '$&$&');
      var ok = /^#[0-9a-f]{6}$/i.test(v);
      text.setAttribute('aria-invalid', String(!ok));
      if (ok) change(v);
    });
    text.addEventListener('blur', function () { sync(); });
    swatches.appendChild(row);
    return { row: row, text: text, picker: picker };
  });

  var presets = el('div', { 'class': 'dbg-presets', role: 'group', 'aria-label': 'Palettes' }, Object.keys(PRESETS).map(function (name) {
    var b = el('button', { type: 'button', text: name });
    b.addEventListener('click', function () { grain.set({ colors: PRESETS[name].slice() }); sync(); });
    b.colors = PRESETS[name].join();
    return b;
  }));

  var sliders = SLIDERS.map(function (s) {
    var id = 'dbg-' + s[0];
    var input = el('input', { id: id, type: 'range', min: s[2], max: s[3], step: s[4] });
    var out = el('output', { 'for': id });
    input.addEventListener('input', function () {
      var change = {};
      change[s[0]] = parseFloat(input.value);
      grain.set(change);
      sync();
    });
    return { key: s[0], format: s[5], input: input, out: out, node: el('div', { 'class': 'dbg-slider' }, [el('label', { 'for': id, text: s[1] }), input, out]) };
  });

  var copyBtn = el('button', { type: 'button', 'class': 'dbg-main', text: 'copy css' });
  var resetBtn = el('button', { type: 'button', text: 'reset' });
  var closeBtn = el('button', { type: 'button', 'class': 'dbg-close', 'aria-label': 'Close the debug panel', title: 'Close (Shift+D)', text: '×' });
  var openBtn = el('button', { type: 'button', 'class': 'dbg-open', text: 'play the opening' });
  openBtn.hidden = !grain.open;
  var note = el('p', { 'class': 'dbg-note', role: 'status' });
  var NOTE = 'Saved on this device only. To publish, paste the css over the palette block in assets/site.css.';
  // shown only where the clipboard is blocked
  var manual = el('textarea', { 'class': 'dbg-manual', readonly: '', rows: '6', 'aria-label': 'Palette css', hidden: '' });

  copyBtn.addEventListener('click', function () {
    var css = grain.css();
    function done() { note.textContent = 'Copied. Paste it over the palette block at the top of assets/site.css.'; }
    function failed() {
      note.textContent = 'The clipboard is blocked here. Copy it by hand:';
      manual.hidden = false;
      manual.value = css;
      manual.select();
    }
    if (navigator.clipboard) navigator.clipboard.writeText(css).then(done, failed);
    else failed();
  });
  resetBtn.addEventListener('click', function () { grain.reset(); sync(); });
  openBtn.addEventListener('click', function () { grain.open(); });
  closeBtn.addEventListener('click', function () { show(false); });

  var panel = el('aside', { 'class': 'dbg', id: 'debug-panel', 'aria-label': 'Debug panel: colors and grain' }, [
    el('div', { 'class': 'dbg-head' }, [el('h2', { text: 'Grain' }), closeBtn]),
    swatches,
    presets,
    el('div', { 'class': 'dbg-sliders' }, sliders.map(function (s) { return s.node; })),
    el('div', { 'class': 'dbg-actions' }, [copyBtn, resetBtn, openBtn]),
    note,
    manual
  ]);

  // the swatches scatter into each other the same way the page does
  function paintSwatches(colors) {
    var w = swatches.clientWidth, h = swatches.clientHeight;
    if (!w || !h) return;
    var g = grain.fit(canvas, w, h), rowH = h / 5;
    grain.withColors(colors, function () {
      grain.paint(canvas, function (x, y, n) {
        var k = Math.floor((y * g + n * 11) / rowH);
        k = Math.min(4, Math.max(0, k)) + n * n * n * 0.1;
        return Math.min(3.99, Math.max(0.01, k)) / 4;
      }, 9);
    });
  }

  function sync(typing) {
    var s = grain.get();
    rows.forEach(function (r, i) {
      r.row.style.color = grain.ink(s.colors[i]);
      r.picker.value = s.colors[i].toLowerCase();
      if (r.text !== typing) { r.text.value = s.colors[i]; r.text.removeAttribute('aria-invalid'); }
    });
    sliders.forEach(function (c) { c.input.value = s[c.key]; c.out.textContent = c.format(s[c.key]); });
    [].forEach.call(presets.children, function (b) { b.setAttribute('aria-pressed', String(b.colors === s.colors.join().toUpperCase())); });
    note.textContent = NOTE;
    manual.hidden = true;
    paintSwatches(s.colors);
  }

  function show(on) {
    panel.hidden = !on;
    try {
      if (on) localStorage.setItem('omt-debug', '1');
      else localStorage.removeItem('omt-debug');
    } catch (e) {}
    if (on) sync();
  }

  document.body.appendChild(panel);
  new ResizeObserver(function () { paintSwatches(grain.get().colors); }).observe(swatches);
  window.omtDebug = { toggle: function () { show(panel.hidden); } };
  show(true);
})();
