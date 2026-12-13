import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicDJ, cleanCategories } from '../music.js';

// A small playlist: two tracks in each of two categories, one in a third.
const TRACKS = [
  { id: 'a1', category: 'classical', seconds: 100 }, { id: 'a2', category: 'classical', seconds: 100 },
  { id: 'b1', category: 'ragtime', seconds: 100 }, { id: 'b2', category: 'ragtime', seconds: 100 },
  { id: 'c1', category: 'songs', seconds: 100 },
];
const dj = (t, options) => {
  const value = new MusicDJ(options);
  value.setTracks(TRACKS);
  t.after(() => clearTimeout(value.timer));
  return value;
};
const vote = (dj, choice) => ({ seq: dj.seq, choice });

test('the clock starts with the first listener and stops with the last', t => {
  const d = dj(t);
  assert.equal(d.snapshot().track, null);
  d.update([{ id: 'p1', listening: true }], true);
  const first = d.snapshot();
  assert.ok(first.track);
  assert.equal(first.running, true);
  d.update([{ id: 'p1', listening: false }], false);
  assert.equal(d.snapshot().running, false);
  assert.equal(d.snapshot().track, first.track);
});

test('a vote counts only from listeners, and needs more than half of them', t => {
  const d = dj(t);
  d.update([{ id: 'p1', listening: true }, { id: 'p2', listening: true }, { id: 'p3', listening: false }], true);
  const seq = d.seq;
  // A player with music off votes: nothing.
  d.update([{ id: 'p1', listening: true }, { id: 'p2', listening: true }, { id: 'p3', listening: false, vote: vote(d, 'skip') }], true);
  assert.equal(d.seq, seq);
  assert.deepEqual(d.snapshot().votes, {});
  // One of two listeners: not yet (more than half is two).
  d.update([{ id: 'p1', listening: true, vote: vote(d, 'skip') }, { id: 'p2', listening: true }, { id: 'p3', listening: false, vote: vote(d, 'skip') }], true);
  assert.equal(d.seq, seq);
  assert.deepEqual(d.snapshot().votes, { p1: 'skip' });
  assert.equal(d.snapshot().need, 2);
  // The second listener agrees: the track changes for everyone, and the votes are spent.
  d.update([{ id: 'p1', listening: true, vote: { seq, choice: 'skip' } }, { id: 'p2', listening: true, vote: { seq, choice: 'skip' } }], true);
  assert.equal(d.seq, seq + 1);
  assert.equal(d.snapshot().reason, 'vote');
  assert.deepEqual(d.snapshot().votes, {});
});

test('turning the music off withdraws a vote and lowers the bar', t => {
  const d = dj(t);
  const members = [{ id: 'p1', listening: true }, { id: 'p2', listening: true }, { id: 'p3', listening: true }];
  d.update(members, true);
  const seq = d.seq;
  d.update([{ id: 'p1', listening: true, vote: vote(d, 'skip') }, { id: 'p2', listening: true }, { id: 'p3', listening: true }], true);
  assert.equal(d.snapshot().need, 2);
  // p1 mutes: their vote goes with them.
  d.update([{ id: 'p1', listening: false, vote: { seq, choice: 'skip' } }, { id: 'p2', listening: true }, { id: 'p3', listening: true }], true);
  assert.deepEqual(d.snapshot().votes, {});
  assert.equal(d.seq, seq);
  // With one listener left, that listener decides alone.
  d.update([{ id: 'p1', listening: false }, { id: 'p2', listening: true, vote: { seq, choice: 'skip' } }, { id: 'p3', listening: false }], true);
  assert.equal(d.seq, seq + 1);
});

test('a picked track plays when most listeners want a change, and the most-picked one wins', t => {
  const d = dj(t);
  d.update([{ id: 'p1', listening: true }, { id: 'p2', listening: true }, { id: 'p3', listening: true }], true);
  const seq = d.seq, other = TRACKS.find(x => x.id !== d.track.id).id;
  d.update([
    { id: 'p1', listening: true, vote: { seq, choice: other } },
    { id: 'p2', listening: true, vote: { seq, choice: 'skip' } },
    { id: 'p3', listening: true },
  ], true);
  assert.equal(d.snapshot().track, other);
});

test('a vote for the playing track, an unknown track or a track of a category switched off does not count', t => {
  const d = dj(t, { categories: ['classical', 'ragtime'] });
  d.update([{ id: 'p1', listening: true }], true);
  const seq = d.seq, current = d.track.id;
  for (const choice of [current, 'nope', 'c1']) {
    d.update([{ id: 'p1', listening: true, vote: { seq, choice } }], true);
    assert.equal(d.seq, seq, choice);
  }
  // A vote cast on an earlier track does not carry over.
  d.update([{ id: 'p1', listening: true, vote: { seq: seq - 1, choice: 'skip' } }], true);
  assert.equal(d.seq, seq);
});

test('only chosen categories play, and switching off the playing one moves on at once', t => {
  const d = dj(t, { categories: 'ragtime' });
  d.update([{ id: 'p1', listening: true }], true);
  assert.equal(d.track.category, 'ragtime');
  for (let i = 0; i < 6; i++) { d.next('end'); assert.equal(d.track.category, 'ragtime'); }
  assert.equal(d.setCategories([]), false);
  assert.equal(d.setCategories(['songs']), true);
  assert.equal(d.track.id, 'c1');
  assert.equal(d.snapshot().reason, 'host');
  assert.deepEqual(cleanCategories('songs,bogus,songs,classical'), ['songs', 'classical']);
});

test('every track plays once before any repeats, and a round never opens with the last one', t => {
  const d = dj(t);
  d.update([{ id: 'p1', listening: true }], true);
  for (let round = 0; round < 20; round++) {
    const seen = new Set([d.track.id]);
    for (let i = 1; i < TRACKS.length; i++) { const last = d.track.id; d.next('end'); assert.notEqual(d.track.id, last); seen.add(d.track.id); }
    assert.equal(seen.size, TRACKS.length);
    const last = d.track.id;
    d.next('end');
    assert.notEqual(d.track.id, last);
  }
});

test('the playlist announces changes, not repeats', t => {
  const d = dj(t), seen = [];
  d.onchange = snapshot => seen.push(snapshot);
  d.update([{ id: 'p1', listening: true }], true);
  d.update([{ id: 'p1', listening: true }], true);
  d.update([{ id: 'p1', listening: true }], true);
  assert.equal(seen.length, 1);
});
