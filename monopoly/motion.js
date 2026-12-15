// The game's interface motion. The HUD is drawn again from scratch on every change (app.js renders it with
// innerHTML), so motion written as CSS on its elements would replay on every redraw. Instead this layer watches
// the HUD and moves only what has really changed:
//   - the turn passes: the last player's tile settles, the next one rises and its token nods once;
//   - the turn card names a new player: it slides in; the dice land with a small settle and the total rises in;
//   - the dock changes height (an auction, a long note): it eases to the new height from its top edge;
//   - the menu opens: its rows follow one another in (game.css unrolls and rolls it up);
//   - the set of actions in the dock changes: the new buttons come up one after another, and when the move is
//     yours the dock shows it once;
//   - money changes hands: the amount on a player's tile flushes green or red as its wheels roll (app.js rolls them);
//   - a player goes bankrupt: their tile fades out slowly;
//   - a new caption or chat line: it rises in;
//   - pop-ups (the dialog, the deed, the drawn card, the drawer, the deeds ledger, the notice) close with a short fade instead of
//     vanishing, by fading out a copy of what was on screen;
//   - the game starts: the panels come on screen in turn;
//   - buttons press in slightly under the pointer.
// One easing curve and a few durations throughout (the ones game.css uses: --ease). Nothing loops. With reduced
// motion (the setting, or the system's) none of it runs.

const EASE = 'cubic-bezier(.22,1,.36,1)';
const PRESS = 140, MENU = 200, ENTER = 360, STAGGER = 50;
const $ = id => document.getElementById(id);
const systemStill = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => document.body.classList.contains('reduce-motion') || systemStill.matches;
const play = (element, keyframes, options) => (still() || !element?.animate) ? null : element.animate(keyframes, { duration: ENTER, easing: EASE, fill: 'backwards', ...options });
const rise = (element, delay = 0, distance = 8, duration = ENTER) => play(element, [{ opacity: 0, transform: `translateY(${distance}px)` }, { opacity: 1, transform: 'none' }], { delay, duration });
const css = name => getComputedStyle(document.body).getPropertyValue(name).trim();

// Pressing a control: a slight scale down, as feedback. The player tiles keep their raised pose, so they are left out.
const style = document.createElement('style');
style.textContent = `
  :is(.button, .icon-btn, .start-menu button, .emotes button, .piece-pick, .preset-card, .bot-toggle):active:not(:disabled) { transform: scale(.97); }
  :is(.button, .icon-btn, .start-menu button, .emotes button, .piece-pick, .preset-card, .bot-toggle) { transition-property: background-color, border-color, color, opacity, transform; transition-duration: ${PRESS}ms; transition-timing-function: ${EASE}; }
  .reduce-motion :is(.button, .icon-btn, .start-menu button, .emotes button, .piece-pick, .preset-card, .bot-toggle):active { transform: none; }
`;
document.head.append(style);

// A copy of what a pop-up showed, faded out where it stood once the real one has gone. The copy keeps the
// element's id so it is styled the same; it is placed after the original, so lookups by id still find the real one.
// The copy is frozen as it looked: its own animations are stopped at the state they had reached, so a card
// does not show its back again or its text rise a second time while it fades.
const snapshots = new Map();
function freeze(original, copy) {
  const from = [original, ...original.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((node, i) => {
    const target = to[i]; if (!target) return;
    const look = getComputedStyle(node);
    target.style.animation = 'none'; target.style.transition = 'none';
    if (look.visibility === 'hidden') target.style.visibility = 'hidden';
    if (look.opacity !== '1') target.style.opacity = look.opacity;
    if (i && look.transform !== 'none') target.style.transform = look.transform;
  });
  return copy;
}
function remember(element) { if (element && !element.hidden && element.isConnected) snapshots.set(element, { copy: freeze(element, element.cloneNode(true)), rect: element.getBoundingClientRect() }); }
function fadeAway(element, { backdrop = null } = {}) {
  const shot = snapshots.get(element); snapshots.delete(element);
  if (!shot || still() || shot.rect.width < 4) return;
  const { copy, rect } = shot;
  copy.removeAttribute('hidden'); copy.removeAttribute('open'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true;
  Object.assign(copy.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', margin: '0', transform: 'none', animation: 'none', pointerEvents: 'none', zIndex: '60', display: copy.tagName === 'DIALOG' ? 'block' : '' });
  let shade = null;
  if (backdrop) { shade = document.createElement('div'); Object.assign(shade.style, { position: 'fixed', inset: '0', background: backdrop, zIndex: '59', pointerEvents: 'none' }); document.body.append(shade); }
  document.body.append(copy);
  const out = copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6px) scale(.98)' }], { duration: MENU, easing: EASE, fill: 'forwards' });
  shade?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MENU, easing: EASE, fill: 'forwards' });
  // Cleared when the fade ends, or by a timer in case the tab stops painting (a background tab never finishes it).
  const clear = () => { copy.remove(); shade?.remove(); };
  out.finished.catch(() => {}).finally(clear); setTimeout(clear, MENU + 150);
}

// Pop-ups shown and hidden with the hidden attribute: remember them while they are up, fade them when they go.
// A pop-up that animates its own content (the card, the deed) is remembered again every few tenths of a second.
function watchPopup(id, options = {}) {
  const element = $(id); if (!element) return;
  let shown = !element.hidden, timer = 0;
  new MutationObserver(() => {
    if (!element.hidden) {
      shown = true; remember(element);
      if (options.refresh && !timer) timer = setInterval(() => { if (element.hidden) { clearInterval(timer); timer = 0; } else remember(element); }, 300);
      return;
    }
    clearInterval(timer); timer = 0;
    if (shown) { shown = false; fadeAway(element, options); }
  }).observe(element, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true });
}

// The dialog: rises in when it opens (with its backdrop), fades out when it closes.
function watchDialog() {
  const dialog = $('modal'); if (!dialog) return;
  let open = dialog.open;
  new MutationObserver(() => {
    if (dialog.open && !open) {
      open = true;
      play(dialog, [{ opacity: 0, transform: 'translateY(12px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: ENTER });
      try { play(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: ENTER, pseudoElement: '::backdrop' }); } catch { /* no backdrop animation in this browser */ }
    } else if (!dialog.open && open) { open = false; fadeAway(dialog, { backdrop: '#07080d99' }); }
    if (dialog.open) remember(dialog);
  }).observe(dialog, { attributes: true, attributeFilter: ['open'], childList: true, subtree: true, characterData: true });
}

// The players: the turn passing, money changing hands, a player going out. The bar is drawn again often, so a
// motion still running when that happens carries on, on the new element, from where it had got to.
function watchPlayers() {
  const bar = $('hud-players'); if (!bar) return;
  let active = null; const cash = new Map(), out = new Set(), running = [];
  const keep = (find, keyframes, options) => { const element = find(); const animation = play(element, keyframes, options); if (animation) running.push({ find, keyframes, options, element, start: performance.now() }); };
  new MutationObserver(() => {
    const tiles = [...bar.querySelectorAll('.ptile')];
    if (!tiles.length) { active = null; cash.clear(); out.clear(); running.length = 0; return; }
    const now0 = performance.now();
    for (let i = running.length - 1; i >= 0; i--) {
      const motion = running[i], elapsed = now0 - motion.start;
      if (elapsed >= (motion.options.duration || ENTER) + (motion.options.delay || 0)) { running.splice(i, 1); continue; }
      const element = motion.find();
      if (element && element !== motion.element) { motion.element = element; const animation = play(element, motion.keyframes, motion.options); if (animation) animation.currentTime = elapsed; }
    }
    const now = tiles.find(tile => tile.classList.contains('active'))?.dataset.player || null;
    if (now !== active) {
      const raised = tiles.find(tile => tile.dataset.player === now), lowered = tiles.find(tile => tile.dataset.player === active);
      if (active !== null) {
        // The raised pose is game.css's own (.ptile.active); the tiles move between it and rest.
        const pose = raised && getComputedStyle(raised).transform;
        const tileOf = id => () => bar.querySelector(`.ptile[data-player="${CSS.escape(id ?? '')}"]`);
        if (raised && pose && pose !== 'none') keep(tileOf(now), [{ transform: 'none' }, { transform: pose }], { duration: ENTER });
        if (lowered && pose && pose !== 'none') keep(tileOf(active), [{ transform: pose }, { transform: 'none' }], { duration: ENTER });
        if (raised) keep(() => tileOf(now)()?.querySelector('.ptoken'), [{ transform: 'scale(1)' }, { transform: 'scale(1.1)', offset: .35 }, { transform: 'scale(1)' }], { duration: 520 });
      }
      active = now;
    }
    for (const tile of tiles) {
      const id = tile.dataset.player, amount = tile.querySelector('.pcash'), value = Number(amount?.dataset.value);
      if (cash.has(id) && value !== cash.get(id)) {
        const color = value > cash.get(id) ? css('--good') : css('--bad');
        keep(() => bar.querySelector(`.pcash[data-cash="${CSS.escape(id)}"]`), [{ color }, { color, offset: .3 }, {}], { duration: 1400, fill: 'none' });
      }
      cash.set(id, value);
      if (tile.classList.contains('out') && !out.has(id)) { out.add(id); play(tile, [{ opacity: 1 }, { opacity: .45 }], { duration: 900, fill: 'none' }); }
    }
  }).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-value'] });
}

// The turn card and the dock.
function watchDock() {
  const turn = $('hud-turn'), dock = $('dock'), panel = $('hud-dock');
  let who = '', total = '', actions = '', mine = false;
  if (turn) new MutationObserver(() => {
    const head = turn.querySelector('.turn-head'), name = head?.querySelector('strong')?.textContent || '';
    if (name && name !== who) { if (who) { rise(head, 0, 8); play(head.querySelector('i'), [{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: ENTER }); rise(turn.querySelector('.turn-detail'), STAGGER, 6); } who = name; }
    const sum = turn.querySelector('.total')?.textContent || '';
    if (sum && sum !== total) {
      // The dice land: each settles from a small tilt, the total rises in beside them.
      turn.querySelectorAll('.die').forEach((die, i) => play(die, [{ transform: 'scale(.82) rotate(-10deg)' }, { transform: 'scale(1.06) rotate(2deg)', offset: .55 }, { transform: 'none' }], { delay: i * 50, duration: 380 }));
      rise(turn.querySelector('.total'), 90, 6, 300); play(turn.querySelector('.doubles'), [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { delay: 180, duration: 300 });
    }
    total = sum;
  }).observe(turn, { childList: true, subtree: true });
  if (dock) new MutationObserver(() => {
    const buttons = [...dock.querySelectorAll('.dock-actions > *')], names = buttons.map(button => button.textContent.trim()).join('|');
    if (names && names !== actions) buttons.slice(0, 6).forEach((button, i) => rise(button, i * STAGGER, 8, 320));
    actions = names;
    // Your move: the dock shows it once, with a ring that opens out from its edge.
    const yours = Boolean(dock.querySelector('.dock-card.mine'));
    if (yours && !mine) play(panel, [{ boxShadow: `0 0 0 0 color-mix(in srgb, ${css('--accent')} 70%, transparent)` }, { boxShadow: '0 0 0 10px transparent' }], { duration: 700, fill: 'none' });
    mine = yours;
  }).observe(dock, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

// The dock's height. Its rows keep their size through a turn, but some moments really need more room or less (an
// auction's bidding, a long note, the game ending). Then the card eases to its new height instead of jumping. It is
// anchored at the bottom of the screen and its contents at its bottom edge (game.css), so the top edge is what moves.
function watchDockSize() {
  const panel = $('hud-dock'); if (!panel) return;
  let last = 0, motion = null;
  const update = () => {
    const shown = panel.getClientRects().length > 0;
    if (!shown) { motion?.cancel(); motion = null; last = 0; return; }
    const from = motion ? panel.getBoundingClientRect().height : last;
    motion?.cancel(); motion = null;
    const to = panel.getBoundingClientRect().height; last = to;
    if (!from || Math.abs(to - from) < 3 || still()) return;
    motion = panel.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], { duration: Math.min(360, 200 + Math.abs(to - from) * .8), easing: EASE });
    const done = motion; done.finished.then(() => { if (motion === done) motion = null; }, () => {});
  };
  new MutationObserver(update).observe(panel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  addEventListener('resize', () => { if (!motion) last = panel.getBoundingClientRect().height; });
}

// New lines in a list rise in; lines already shown stay still when the list is drawn again.
function watchLines(selector) {
  let seen = new Set(), first = true;
  const scan = () => {
    const list = document.querySelector(selector); if (!list) return;
    const now = new Set(), items = [...list.children];
    items.forEach(item => { const key = item.textContent; now.add(key); if (!first && !seen.has(key)) rise(item, 0, 8, 300); });
    seen = now; first = false;
  };
  new MutationObserver(scan).observe($('hud') || document.body, { childList: true, subtree: true });
}

// The menu opening: game.css unrolls it; its rows follow one after another, a few hundredths of a second apart.
function watchMenu() {
  const root = $('hud-menu'); if (!root) return;
  let open = Boolean(root.querySelector('.menu.open'));
  new MutationObserver(() => {
    const menu = root.querySelector('.menu'), now = Boolean(menu?.classList.contains('open'));
    if (now && !open) [...menu.querySelectorAll('.menu-list > li:not(.sep), .menu-sound, .menu-status')].slice(0, 16).forEach((row, i) => rise(row, 30 + i * 18, -6, 280));
    open = now;
  }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

// The game coming on screen: the players, the dock, the menu and the camera controls, one after another.
function watchScreen() {
  let screen = document.body.dataset.screen;
  new MutationObserver(() => {
    const next = document.body.dataset.screen;
    if (next === screen) return;
    if (next === 'game') [['hud-players', 12], ['hud-dock', 16], ['hud-menu', 8], ['hud-right', 8]].forEach(([id, distance], i) => rise($(id), 80 + i * 60, distance, 420));
    screen = next;
  }).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
}

function start() {
  watchPopup('hud-deed', { refresh: true }); watchPopup('hud-card', { refresh: true }); watchPopup('drawer'); watchPopup('notice');
  watchPopup('hud-scrim'); watchPopup('ledger'); watchPopup('ledger-scrim');
  watchDialog(); watchPlayers(); watchDock(); watchDockSize(); watchMenu(); watchScreen();
  watchLines('#narration'); watchLines('.chat-log');
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
