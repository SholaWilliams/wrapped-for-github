import assert from 'node:assert/strict';
import test from 'node:test';
import { GENRES, afrobeats, PITCHED, VOICES, part, rng } from '../web/src/lib/music/genres.ts';
import { DEFAULT_PREFS, parsePrefs } from '../web/src/lib/music/prefs.ts';

test('the 32-bar cycle: intro once, then A, B and a break, repeating from bar 4', () => {
  assert.deepEqual([0, 3, 4, 15, 16, 27, 28, 31, 32, 59].map(part), ['intro', 'intro', 'a', 'a', 'b', 'b', 'break', 'break', 'a', 'break']);
});

test('every genre gives valid notes for 64 bars', () => {
  assert.equal(new Set(GENRES.map(g => g.id)).size, GENRES.length);
  for (const g of GENRES) {
    const r = rng(1);
    for (let i = 0; i < 64; i++) {
      const notes = g.bar(i, r);
      assert.ok(notes.length > 0, `${g.id} bar ${i} is empty`);
      for (const n of notes) {
        const where = `${g.id} bar ${i} ${n.voice} step ${n.step}`;
        assert.ok((VOICES as readonly string[]).includes(n.voice), where);
        assert.ok(n.step >= 0 && n.step < 16, where);
        assert.ok(n.vel > 0 && n.vel <= 1.2, `${where} vel ${n.vel}`);
        assert.ok(n.len === undefined || n.len > 0, where);
        if (PITCHED.has(n.voice)) assert.ok(Number.isInteger(n.pitch) && n.pitch! >= 24 && n.pitch! <= 100, `${where} pitch ${n.pitch}`);
      }
    }
  }
});

test('kicks play in the A section and stop in the break', () => {
  for (const g of GENRES) {
    assert.ok(g.bar(4, rng(1)).some(n => n.voice === 'kick'), `${g.id} has no kick in A`);
    assert.ok(!g.bar(28, rng(1)).some(n => n.voice === 'kick'), `${g.id} kicks in the break`);
  }
});

test('the same seed gives the same bar', () => {
  for (const g of GENRES) assert.deepEqual(g.bar(17, rng(7)), g.bar(17, rng(7)));
});

test('stored music choice falls back field by field', () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('not json'), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{"genre":"lofi","volume":0.3}'), { genre: 'lofi', volume: 0.3 });
  assert.deepEqual(parsePrefs('{"genre":"polka","volume":0.3}'), { genre: DEFAULT_PREFS.genre, volume: 0.3 });
  assert.deepEqual(parsePrefs('{"genre":"lofi","volume":5}'), { genre: 'lofi', volume: DEFAULT_PREFS.volume });
  assert.deepEqual(parsePrefs('[1,2]'), DEFAULT_PREFS);
});

test('afrobeats piano follows the user part: C6 Em D6, then Em D6 C6, third chord held to the bar end', () => {
  const g = afrobeats;
  const pcs = (bar: number) => [0, 4, 8].map(s => [...new Set(g.bar(bar, rng(1)).filter(n => n.voice === 'piano' && Math.floor(n.step) === s).map(n => n.pitch! % 12))].sort((a, b) => a - b));
  const C6 = [0, 4, 7, 9], EM = [4, 7, 11], D6 = [2, 6, 9, 11];
  assert.deepEqual(pcs(4), [C6, EM, D6]);
  assert.deepEqual(pcs(5), [EM, D6, C6]);
  assert.ok(g.bar(4, rng(1)).filter(n => n.voice === 'piano' && n.step >= 8).every(n => n.len === 8));
});

test('afrobeats ocarina plays short low–high D then C chords an octave lower on "&" and "a" before every count, from the pair before the last count of bar 4', () => {
  const g = afrobeats;
  const oc = (bar: number) => Object.fromEntries(Object.entries(Object.groupBy(g.bar(bar, rng(1)).filter(n => n.voice === 'ocarina'), n => Math.floor(n.step))).map(([s, ns]) => [s, ns!.map(n => n.pitch!)]));
  const C = [48, 52, 55, 60], D = [50, 54, 57, 62], up = (c: number[]) => c.map(n => n + 12);
  assert.deepEqual([oc(2), oc(3)], [{}, {}]);
  assert.deepEqual(oc(4), { 10: D, 11: up(D), 14: D, 15: up(D) });
  assert.ok(g.bar(5, rng(1)).filter(n => n.voice === 'ocarina').every(n => n.len! < 0.5), 'chops are short');
  // each chord plays 4 pairs in a row: D D D D, then C C C C
  assert.deepEqual(oc(5), { 2: D, 3: up(D), 6: D, 7: up(D), 10: C, 11: up(C), 14: C, 15: up(C) });
  assert.deepEqual(oc(6), { 2: C, 3: up(C), 6: C, 7: up(C), 10: D, 11: up(D), 14: D, 15: up(D) });
});
