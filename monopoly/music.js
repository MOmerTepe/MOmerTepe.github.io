// Background music: public-domain and freely licensed recordings (built by tools/build_music.py, credits in
// assets/music/CREDITS.md), in four categories, under the table sounds on their own fader.
//
// Two parts. MusicDJ keeps the playlist: which categories are on, which track plays and since when, and the votes to
// change it. On a device of its own (the menu, a local game) the device keeps one; in an online room only the host's
// counts, and every guest follows it (network.js carries it), so the whole table hears the same track at the same
// moment. MusicPlayer plays whatever the playlist says, streaming the track from an <audio> element rather than decoding
// it whole, while sound is on, the music fader is up and the tab is in view.
const MUSIC_DIR = new URL('./assets/music/', import.meta.url);
const MUSIC_VERSION = '20261212-2';
// The music's level against the table sounds with its fader at 80: it sits under the dice and the coins.
const MUSIC_LEVEL = .42;
// Seconds of quiet between one track and the next.
const GAP = 4;
// How far a player may drift from the playlist's clock before it is put back, in seconds.
const DRIFT = 2;

export const CATEGORIES = [
  { id: 'classical', name: ['Classical', 'Klasik'] },
  { id: 'ragtime', name: ['Ragtime', 'Ragtime'] },
  { id: 'marches', name: ['Ottoman marches', 'Osmanlı marşları'] },
  { id: 'songs', name: ['Turkish songs', 'Türküler'] },
];
const KNOWN = CATEGORIES.map(category => category.id);
// The categories in a list (or a comma-separated string), known ones only, each once.
export const cleanCategories = value => [...new Set((Array.isArray(value) ? value : String(value ?? '').split(',')).filter(id => KNOWN.includes(id)))];

// The playlist file, loaded once. One that fails to load leaves the game without music, nothing worse.
let loading = null;
export const loadTracks = () => loading ??= fetch(new URL(`music.json?v=${MUSIC_VERSION}`, MUSIC_DIR)).then(r => r.json()).then(list => Array.isArray(list) ? list : []).catch(() => []);

const shuffle = list => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

// The playlist. Its members are the people at the table: { id, listening, vote }. Listening means sound is on and the
// music fader is above zero; only listeners are counted, so a player with the music off can neither vote nor make a
// vote harder to win. A vote is { seq, choice }: skip, or a track to play instead, cast on the track numbered seq (every
// change of track counts up, so a vote never carries over to the next one). When more than half of the listeners have
// voted, the track changes: to the track most of them picked, or, if they only asked to skip, to the next in the shuffle.
export class MusicDJ {
  constructor({ categories } = {}) {
    const chosen = cleanCategories(categories);
    this.categories = new Set(chosen.length ? chosen : KNOWN);
    this.tracks = []; this.byId = new Map();
    this.track = null; this.seq = 0; this.reason = '';
    // The clock runs while someone listens: startedAt is when the track would have begun, pausedAt where it stopped.
    this.running = false; this.startedAt = 0; this.pausedAt = 0;
    this.order = []; this.members = []; this.timer = 0; this.emitted = '';
    // Called with a snapshot whenever the playlist changes.
    this.onchange = null;
  }
  setTracks(list) {
    this.tracks = list; this.byId = new Map(list.map(track => [track.id, track]));
    if (this.running && !this.track) this.next('start'); else this.emit();
  }
  pool() { return this.tracks.filter(track => this.categories.has(track.category)); }
  elapsed() { return this.track ? (this.running ? (Date.now() - this.startedAt) / 1000 : this.pausedAt) : 0; }
  // The host's choice. A track of a category just switched off stops at once. At least one category stays on.
  setCategories(ids) {
    const chosen = cleanCategories(ids);
    if (!chosen.length) return false;
    this.categories = new Set(chosen); this.order = [];
    if (this.track && !this.categories.has(this.track.category)) this.next('host'); else this.emit();
    return true;
  }
  // Who is at the table and how they stand, and whether the clock should run (someone hears it).
  update(members, running) {
    this.members = (members || []).map(m => ({ id: m.id, listening: !!m.listening, vote: m.vote || null }));
    if (running !== this.running) {
      if (running) {
        this.running = true;
        if (!this.track) { this.next('start'); return; }
        this.startedAt = Date.now() - this.pausedAt * 1000; this.schedule();
      } else {
        this.pausedAt = this.elapsed(); this.running = false; clearTimeout(this.timer);
      }
    }
    const { votes, need, listeners } = this.tally();
    if (listeners.length && Object.keys(votes).length >= need) {
      const counts = new Map();
      for (const choice of Object.values(votes)) if (choice !== 'skip') counts.set(choice, (counts.get(choice) || 0) + 1);
      const top = Math.max(0, ...counts.values()), best = [...counts].filter(([, n]) => n === top).map(([id]) => id);
      this.next('vote', best.length ? best[Math.floor(Math.random() * best.length)] : null);
      return;
    }
    this.emit();
  }
  valid(choice) {
    if (choice === 'skip') return !!this.track;
    return choice !== this.track?.id && this.categories.has(this.byId.get(choice)?.category);
  }
  tally() {
    const listeners = this.members.filter(m => m.listening).map(m => m.id), votes = {};
    for (const m of this.members) if (m.listening && m.vote?.seq === this.seq && this.valid(m.vote.choice)) votes[m.id] = m.vote.choice;
    return { listeners, votes, need: Math.floor(listeners.length / 2) + 1 };
  }
  // The next track: the one picked, or the next of the shuffle. Every track plays once before any plays again, and a
  // new round never opens with the one that closed the last.
  next(reason, pick = null) {
    clearTimeout(this.timer);
    const pool = this.pool().map(track => track.id), current = this.track?.id;
    let id = pick && pool.includes(pick) ? pick : null;
    if (id) this.order = this.order.filter(x => x !== id);
    else {
      this.order = this.order.filter(x => pool.includes(x) && x !== current);
      if (!this.order.length) {
        this.order = shuffle(pool);
        if (this.order.length > 1 && this.order[0] === current) { const j = 1 + Math.floor(Math.random() * (this.order.length - 1)); [this.order[0], this.order[j]] = [this.order[j], this.order[0]]; }
      }
      id = this.order.shift() ?? null;
    }
    this.track = id ? this.byId.get(id) : null;
    this.seq++; this.reason = reason; this.pausedAt = 0; this.startedAt = Date.now();
    this.schedule(); this.emit();
  }
  schedule() {
    clearTimeout(this.timer);
    if (!this.running || !this.track) return;
    this.timer = setTimeout(() => this.next('end'), Math.max(0, this.track.seconds + GAP - this.elapsed()) * 1000);
  }
  // What the table needs to hear the same thing: sent to every guest, and read by this device's own player.
  snapshot() {
    const { votes, need, listeners } = this.tally();
    return { seq: this.seq, track: this.track?.id ?? null, elapsed: Math.round(this.elapsed() * 100) / 100, running: this.running, categories: [...this.categories], votes, listeners, need, reason: this.reason };
  }
  emit() {
    const snapshot = this.snapshot(), key = JSON.stringify({ ...snapshot, elapsed: 0 });
    if (key === this.emitted) return;
    this.emitted = key; this.onchange?.(snapshot);
  }
}

export class MusicPlayer {
  constructor(sounds) {
    this.sounds = sounds; this.tracks = null; this.byId = new Map(); this.schedule = null;
    this.audio = null; this.fade = null; this.loaded = null; this.playing = false;
    this.switchTimer = 0; this.pauseTimer = 0; this.checkTimer = 0; this.syncing = false; this.again = false;
    // Called at the start of every sync, so the playlist hears at once when this player's music goes on or off.
    this.onsync = null;
    // The player's pause button: paused, the music is off for this player as if its fader were at zero.
    this.paused = false;
  }
  setTracks(list) { this.tracks = list; this.byId = new Map(list.map(track => [track.id, track])); this.sync(); }
  // Sound on, the music fader up and not paused: this player counts as listening, and may vote.
  get listening() { const s = this.sounds; return Boolean(!this.paused && s.sound && (s.volume.music ?? 80) > 0); }
  setPaused(paused) { this.paused = !!paused; this.sync(); }
  // Listening, with audio allowed to start (it needs a click first) and the tab in view.
  get hearing() { const c = this.sounds.context; return this.listening && c?.state === 'running' && !(typeof document !== 'undefined' && document.hidden); }
  // A playlist snapshot to play from. Its elapsed time is counted from the moment it arrives.
  follow(snapshot) { this.schedule = snapshot ? { ...snapshot, at: Date.now() } : null; this.sync(); }
  position() { const s = this.schedule; return s ? s.elapsed + (s.running ? (Date.now() - s.at) / 1000 : 0) : 0; }
  // Starts, stops or moves the music to match the playlist and the settings. Called whenever either changes, on every
  // click (browsers let audio start only after one), when the tab is hidden or shown, and every few seconds while it plays.
  sync() {
    if (this.syncing) { this.again = true; return; }
    this.syncing = true;
    try { do { this.again = false; this.onsync?.(); this.apply(); } while (this.again); }
    finally { this.syncing = false; }
  }
  apply() {
    const s = this.schedule, track = s && this.byId.get(s.track);
    if (!(this.hearing && track && s.running && this.position() < track.seconds - .5)) { this.stop(); return; }
    this.wire(); clearTimeout(this.pauseTimer);
    if (this.loaded !== track.id) {
      // Another track: the one playing fades out first.
      if (this.playing && this.loaded) {
        if (!this.switchTimer) { this.ramp(0, .4); this.switchTimer = setTimeout(() => { this.switchTimer = 0; this.playing = false; this.loaded = null; this.sync(); }, 450); }
        return;
      }
      this.loaded = track.id;
      this.audio.src = new URL(`${track.id}.mp3?v=${MUSIC_VERSION}`, MUSIC_DIR).href;
      this.ramp(0, 0);
      this.audio.addEventListener('loadedmetadata', () => this.seek(.25), { once: true });
      this.play();
      return;
    }
    this.seek();
    if (!this.playing) this.play();
  }
  // The element and its path into the mix: element, then a fade, then the music fader.
  wire() {
    if (this.audio) return;
    const c = this.sounds.context;
    this.audio = new Audio(); this.audio.preload = 'auto';
    this.fade = c.createGain(); this.fade.gain.value = 0;
    c.createMediaElementSource(this.audio).connect(this.fade); this.fade.connect(this.sounds.bus('music'));
  }
  // Back to the playlist's moment if this player has wandered from it (a slow load, a stall, a late join).
  seek(tolerance = DRIFT) {
    const a = this.audio;
    if (!a || a.readyState < 1 || a.seeking) return;
    const want = this.position();
    if (Math.abs(a.currentTime - want) > tolerance) try { a.currentTime = want; } catch {}
  }
  play() {
    this.playing = true;
    // A browser that still refuses is asked again at the next sync.
    this.audio.play()?.catch(() => { this.playing = false; });
    this.ramp(MUSIC_LEVEL, 2);
    clearInterval(this.checkTimer); this.checkTimer = setInterval(() => this.sync(), 4000);
  }
  // Fade out, then pause where it is.
  stop() {
    clearTimeout(this.switchTimer); this.switchTimer = 0; clearInterval(this.checkTimer);
    if (!this.playing) return;
    this.playing = false;
    this.ramp(0, .6); clearTimeout(this.pauseTimer);
    this.pauseTimer = setTimeout(() => { if (!this.playing) this.audio.pause(); }, 700);
  }
  ramp(value, time) {
    if (!this.fade) return;
    const g = this.fade.gain, now = this.sounds.context.currentTime;
    g.cancelScheduledValues(now);
    if (!time) { g.setValueAtTime(value, now); return; }
    g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(value, now + time);
  }
}
