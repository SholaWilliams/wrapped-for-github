// Background music patterns (reports/public-release-plan.md R9). Pure data: no Web Audio here, so Node tests run it.
// Every pattern is original to this app. A bar has 16 steps (16th notes). Pitches are MIDI numbers.

export const VOICES = [
  'kick', 'snare', 'gsnare', 'clap', 'hat', 'openhat', 'shaker', 'tamb', 'rim', 'block', 'conga',
  'log', 'bass', 'sub', 'fretbass', 'steel', 'nylon', 'keys', 'piano', 'stab', 'pad', 'arp', 'glock', 'flute', 'ocarina', 'vox', 'crackle'
] as const;
export type Voice = typeof VOICES[number];
export const PITCHED: ReadonlySet<Voice> = new Set<Voice>(['log', 'bass', 'sub', 'fretbass', 'steel', 'nylon', 'keys', 'piano', 'stab', 'pad', 'arp', 'glock', 'flute', 'ocarina', 'vox', 'conga', 'block']);

/**
 * One note. `step` is 0 to under 16 and may be fractional (strums, humanising). `len` is in steps.
 * `from` is a pitch to slide from (log drum, fretted bass). `syl` is a syllable for the voice chop, such as "cho".
 */
export type Note = { step: number; voice: Voice; vel: number; pitch?: number; len?: number; from?: number; syl?: string };
export type Rng = () => number;
export type Genre = {
  id: string; name: string; bpm: number;
  /** Delay of odd 16ths, as a fraction of one step. */
  swing: number;
  /** Bus level that evens out loudness between genres (set from offline renders). */
  gain: number;
  /** Kicks duck the bass, pad and stabs. */
  duck?: boolean;
  /** Low-pass on the whole bus, in Hz. */
  lowpass?: number;
  /** Slow pitch wobble on the electric piano (tape). */
  wobble?: boolean;
  /** Echo time in beats. */
  echo?: number;
  bar: (index: number, r: Rng) => Note[];
};

/** Seeded random numbers (mulberry32), so a bar sounds alive but tests repeat. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Part = 'intro' | 'a' | 'b' | 'break';
/** 32-bar cycle: bars 0–3 intro (first pass only), 4–15 A, 16–27 B, 28–31 break, then back to bar 4. */
export function cycleBar(i: number): number { return i < 4 ? i : 4 + (i - 4) % 28; }
export function part(i: number): Part {
  const c = cycleBar(i);
  return c < 4 ? 'intro' : c < 16 ? 'a' : c < 28 ? 'b' : 'break';
}
/** The last bar before a section change. */
export const fill = (i: number) => [3, 15, 27, 31].includes(cycleBar(i));

const clampStep = (s: number) => Math.min(15.99, Math.max(0, s));

/** Adds hits with small random velocity and optional timing drift. */
function hits(out: Note[], r: Rng, voice: Voice, steps: number[], vel: number, extra: Partial<Note> = {}, drift = 0) {
  for (const s of steps) out.push({ step: clampStep(s + (r() - 0.5) * drift), voice, vel: vel * (0.88 + 0.24 * r()), ...extra });
}
/** Adds a chord. `spread` staggers the notes in steps (a strum); negative spreads go high to low. */
function chord(out: Note[], r: Rng, voice: Voice, step: number, pitches: number[], vel: number, len: number, spread = 0, drift = 0) {
  const order = spread < 0 ? [...pitches].reverse() : pitches;
  const start = step + (r() - 0.5) * drift;
  order.forEach((pitch, k) => out.push({ step: clampStep(start + k * Math.abs(spread)), voice, pitch, vel: vel * (0.9 + 0.2 * r()), len }));
}
const range = (from: number, to: number, by = 1) => Array.from({ length: Math.ceil((to - from) / by) }, (_, k) => from + k * by);

// ---------- Techno house: 124 BPM, A minor ----------
const HOUSE = [
  { root: 33, notes: [57, 60, 64] }, // Am
  { root: 29, notes: [57, 60, 65] }, // F
  { root: 36, notes: [55, 60, 64] }, // C
  { root: 31, notes: [55, 59, 62] } // G
];
const technoHouse: Genre = {
  id: 'techno-house', name: 'Techno house', bpm: 124, swing: 0, gain: 0.85, duck: true, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = HOUSE[(i >> 1) & 3]; const cb = cycleBar(i);
    chord(out, r, 'pad', 0, c.notes, p === 'intro' ? 0.35 : 0.5, 16);
    if (p !== 'break') hits(out, r, 'kick', [0, 4, 8, 12], 0.95);
    if (p === 'intro') hits(out, r, 'hat', [2, 6, 10, 14], 0.3);
    else hits(out, r, 'openhat', [2, 6, 10, 14], p === 'break' ? 0.3 : 0.5);
    if (p === 'b') hits(out, r, 'hat', range(0, 16).filter(s => s % 4 !== 2), 0.22);
    if (p === 'a' || p === 'b') {
      hits(out, r, 'clap', [4, 12], 0.8);
      for (const s of range(0, 16)) if (s % 4) out.push({ step: s, voice: 'bass', pitch: c.root + (s % 4 === 2 ? 12 : 0), vel: s % 4 === 2 ? 0.75 : 0.6, len: 0.8 });
      for (const s of p === 'b' || i & 1 ? [3, 10] : [10]) chord(out, r, 'stab', s, c.notes.map(n => n + 12), 0.45, 1);
    }
    if (p === 'b' || p === 'break') {
      const order = [0, 1, 2, 1];
      for (const s of range(0, 16, 2)) out.push({ step: s, voice: 'arp', pitch: c.notes[order[(s / 2) % 4]] + 12, vel: p === 'break' ? 0.35 : 0.3, len: 0.9 });
    }
    if (cb === 31) for (const s of range(8, 16)) out.push({ step: s, voice: 'clap', vel: 0.2 + (s - 8) * 0.07 });
    else if (fill(i) && p !== 'intro') hits(out, r, 'clap', [13, 14, 15], 0.45);
    return out;
  }
};

// ---------- Acoustic indie: 96 BPM, G major ----------
const INDIE = [
  { root: 43, strings: [43, 47, 50, 55, 59, 67], glock: [[0, 79], [4, 83], [6, 86], [12, 83]] }, // G
  { root: 38, strings: [50, 57, 62, 66], glock: [[0, 81], [4, 78], [8, 81], [12, 86]] }, // D
  { root: 40, strings: [40, 47, 52, 55, 59, 64], glock: [[0, 83], [6, 79], [8, 76], [12, 79]] }, // Em
  { root: 36, strings: [48, 52, 55, 60, 64], glock: [[0, 76], [4, 79], [8, 84], [14, 83]] } // C
];
const STRUM: [number, number][] = [[0, 0.8], [4, 0.6], [6, -0.45], [10, -0.45], [12, 0.6], [14, -0.45]];
const acousticIndie: Genre = {
  id: 'acoustic-indie', name: 'Acoustic indie', bpm: 96, swing: 0.08, gain: 0.54, echo: 0.5,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = INDIE[i & 3];
    const soft = p === 'break' ? 0.6 : 1;
    for (const [s, v] of STRUM) {
      const down = v > 0;
      chord(out, r, 'steel', s, down ? c.strings : c.strings.slice(-4), Math.abs(v) * soft, 4, down ? 0.12 : -0.08, 0.06);
    }
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', p === 'b' ? [0, 8, 10] : [0, 8], 0.8, {}, 0.04);
      hits(out, r, 'snare', [4, 12], 0.45, {}, 0.04);
      out.push({ step: 0, voice: 'sub', pitch: c.root, vel: 0.8, len: 6 }, { step: 7, voice: 'sub', pitch: c.root, vel: 0.5, len: 1 }, { step: 8, voice: 'sub', pitch: c.root, vel: 0.7, len: 6 });
      if (fill(i)) hits(out, r, 'snare', [13, 14, 15], 0.35, {}, 0.03);
    }
    if (p !== 'break' && (p !== 'intro' || i >= 2)) hits(out, r, 'tamb', p === 'b' ? range(0, 16).filter(s => s % 2) : [2, 6, 10, 14], p === 'b' ? 0.28 : 0.35, {}, 0.05);
    if (p === 'b' || p === 'break') for (const [s, pitch] of c.glock) out.push({ step: s, voice: 'glock', pitch, vel: 0.35, len: 4 });
    return out;
  }
};

// ---------- Afrobeats: 103 BPM, G major ----------
// The user's own two-bar part (2026-12-09), in G (do = G):
// - piano: bar 1 C6 – Em – D6 (fa–la–so), bar 2 Em – D6 – C6 (la–so–fa); one chord per beat, the third held to the bar end;
// - ocarina: short, choppy plain major triads (D F# A, C E G, no 6th), low in the register, a low–high octave pair before every count (on "&" and "a", the count
//   itself empty): each chord plays 4 pairs in a row, D first, then C.
//   It enters in bar 4, the first bass bar, on the pair before that bar's last count (step 10);
// - bass: a fingered bass plucked over the neck, sliding between notes; same groove as before, on the new chords.
// Drum feel from the user's reference track: kick on steps 0, 7 and 9, claps on 2 and 4, open hat on the offbeats.
type Chord = { piano: number[]; pool: number[] };
const C6: Chord = { piano: [60, 64, 67, 69], pool: [64, 67, 69, 72] };
const EM: Chord = { piano: [59, 64, 67, 71], pool: [64, 67, 71, 76] };
const D6: Chord = { piano: [57, 62, 66, 71], pool: [62, 66, 69, 71] };
/** Chords on beats 1, 2 and 3 (held through 4), for even and odd bars. */
const AFRO_BARS = [[C6, EM, D6], [EM, D6, C6]];
/** [step, pitch, length, velocity, slide from] */
type BassNote = [number, number, number, number, number?];
const AFRO_BASS: BassNote[][] = [
  [[0, 36, 2.5, 0.85, 40], [3, 36, 0.8, 0.45], [4, 40, 2, 0.8, 36], [6, 35, 1, 0.55], [8, 38, 3, 0.85, 35], [11, 33, 1, 0.55], [12, 38, 2, 0.7], [14, 42, 1.5, 0.55]],
  [[0, 40, 2.5, 0.85, 42], [3, 40, 0.8, 0.45], [4, 38, 2, 0.8, 40], [6, 33, 1, 0.55], [8, 36, 3, 0.85, 33], [11, 31, 1, 0.55], [12, 36, 2, 0.7], [14, 40, 1.5, 0.55]]
];
/** Ocarina chords for even and odd bars, low octave. Spread so that so and la are a ninth apart: side by side they buzz. */
const OCARINA = [[50, 54, 57, 62], [48, 52, 55, 60]]; // D major (D F# A D), C major (C E G C): plain triads, root doubled, no added 6th
/** One pair before a count, 0.12 step (about 17 ms) behind the grid, so it does not rush the beat. Short chops; `accent` 1 = strong, below 1 = soft. */
function ocarinaPair(out: Note[], step: number, notes: number[], accent = 1) {
  for (const n of notes) out.push({ step: step + 0.12, voice: 'ocarina', pitch: n, vel: OCARINA_VEL * accent, len: 0.45 }, { step: step + 1.12, voice: 'ocarina', pitch: n + 12, vel: OCARINA_VEL * accent * 0.7, len: 0.45 });
}
const OCARINA_VEL = 0.145; // re-measure against the piano after any change to the voice or the length
const PICK_STEPS = [0, 2, 3, 5, 6, 8, 10, 11, 13, 14];
const PICK_NOTES = [3, 1, 2, 0, 2, 3, 1, 2, 0, 2];
const AFRO_SHAKE = [0.8, 0.55, 0.7, 0.45, 0.95, 0.45, 0.5, 0.5, 0.7, 0.8, 0.3, 0.75, 0.85, 0.8, 0.6, 0.45];
export const afrobeats: Genre = {
  id: 'afrobeats', name: 'Afrobeats', bpm: 103, swing: 0.1, gain: 0.5, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const chords = AFRO_BARS[i & 1];
    const at = (s: number) => chords[Math.min(2, Math.floor(s / 4))];
    PICK_STEPS.forEach((s, k) => out.push({ step: clampStep(s + (r() - 0.5) * 0.05), voice: 'steel', pitch: at(s).pool[PICK_NOTES[k]], vel: ([3, 6, 11, 14].includes(s) ? 0.44 : 0.32) * (p === 'intro' ? 1 : 0.75) * (0.9 + 0.2 * r()), len: 1.4 }));
    for (const s of range(0, 16)) out.push({ step: s, voice: 'shaker', vel: 0.38 * AFRO_SHAKE[s] * (0.88 + 0.24 * r()) });
    hits(out, r, 'conga', [2, 10], 0.5, { pitch: 64 }, 0.04);
    hits(out, r, 'conga', [5, 15], 0.55, { pitch: 57 }, 0.04);
    if (p !== 'intro' || i >= 2) { hits(out, r, 'rim', [11, 13], 0.45); hits(out, r, 'rim', [2], 0.3); }
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', [0, 9], 1.05);
      hits(out, r, 'kick', p === 'b' ? [7, 13] : [7], 0.74);
      hits(out, r, 'clap', [4, 12], 0.55);
      hits(out, r, 'openhat', [2, 10], 0.3);
      for (const [s, pitch, len, vel, from] of AFRO_BASS[i & 1]) out.push({ step: s, voice: 'fretbass', pitch, vel, len, from });
    }
    if (p !== 'intro') {
      [0, 4, 8].forEach((s, k) => chord(out, r, 'piano', s, chords[k].piano, 0.32, k === 2 ? 8 : 4, 0.02, 0.03));
      // Bar 4 is the first bass bar: the ocarina joins on the pair before its last count (pair 2 of the run).
      // Each chord plays 4 pairs in a row, D first, then C, so its changes sit 2 pairs after the piano's.
      for (const s of [2, 6, 10, 14]) {
        const q = (i - 4) * 4 + (s - 2) / 4;
        if (q >= 2) ocarinaPair(out, s, OCARINA[Math.floor((q - 2) / 4) & 1], s === 2 || s === 10 ? 1 : 0.75);
      }
    }
    if (fill(i) && p !== 'intro') hits(out, r, 'conga', [12, 13, 14, 15], 0.5, { pitch: 64 }, 0.03);
    return out;
  }
};

// ---------- Lo-fi: 80 BPM, swung, D minor ----------
const LOFI = [
  { root: 38, keys: [53, 57, 60, 64] }, // Dm9
  { root: 43, keys: [53, 57, 59, 64] }, // G13
  { root: 36, keys: [52, 55, 59, 62] }, // Cmaj9
  { root: 45, keys: [55, 58, 61, 64] } // A7(b9)
];
const LOFI_TUNE: [number, number, number][][] = [[[2, 76, 3], [6, 74, 2], [8, 72, 4]], [[0, 69, 4], [6, 72, 2], [10, 74, 6]]];
const lofi: Genre = {
  id: 'lofi', name: 'Lo-fi', bpm: 80, swing: 0.22, gain: 0.48, lowpass: 3600, wobble: true, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = LOFI[i & 3];
    out.push({ step: 0, voice: 'crackle', vel: 0.5, len: 16 });
    chord(out, r, 'keys', 0, c.keys, p === 'break' ? 0.4 : 0.55, 10, 0.15, 0.08);
    if (p !== 'intro') chord(out, r, 'keys', 10, c.keys.slice(1), 0.32, 6, 0.08, 0.08);
    if (p === 'b') for (const [s, pitch, len] of LOFI_TUNE[i & 1]) out.push({ step: s, voice: 'keys', pitch, vel: 0.4, len });
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', p === 'b' ? [0, 7, 9, 10] : [0, 7, 10], 0.8, {}, 0.05);
      hits(out, r, 'snare', [4, 12], 0.7, {}, 0.05);
      out.push({ step: 0, voice: 'sub', pitch: c.root, vel: 0.8, len: 6 }, { step: 7, voice: 'sub', pitch: c.root, vel: 0.55, len: 2 }, { step: 10, voice: 'sub', pitch: c.root + 7, vel: 0.7, len: 5 });
    }
    if (p !== 'intro' || i >= 2) for (const s of range(0, 16)) out.push({ step: s, voice: 'hat', vel: (s % 2 ? 0.12 : 0.26) * (p === 'break' ? 0.5 : 1) * (0.85 + 0.3 * r()) });
    return out;
  }
};

// ---------- Amapiano: 113 BPM, B minor ----------
// Style from the user's reference track and amapiano production guides (2026-12-09): B minor, a slow i–iv vamp with ninths,
// a deep log drum in its real low octave that glides between notes (the glide gives the punch), a shaker that never stops
// and sits slightly off the grid, soft piano stabs, and a voice-like synth chop ("cho cho a-ku-chi", no words).
const PIANO = [
  { lo: 30, hi: 35, keys: [57, 61, 62, 66] }, // Bm9: log on F#1 and B1
  { lo: 28, hi: 35, keys: [55, 59, 62, 66] }, // Em9: E1 and B1
  { lo: 31, hi: 38, keys: [54, 59, 62, 67] }, // Gmaj7: G1 and D2
  { lo: 30, hi: 37, keys: [57, 61, 64, 66] } // F#m7: F#1 and C#2
];
/** [step, note (0 low, 1 high, 2 high + octave), length, velocity, glide from the previous note (1)] */
const LOG: [number, number, number, number, number][][] = [
  [[0, 1, 2.5, 0.95, 0], [2, 0, 1, 0.45, 0], [4, 0, 2.5, 0.85, 1], [6, 1, 1, 0.5, 0], [10, 2, 1.5, 0.9, 1], [13, 0, 3, 0.95, 1]],
  [[0, 0, 2.5, 0.95, 0], [2, 0, 1, 0.45, 0], [4, 1, 2.5, 0.85, 1], [6, 0, 1, 0.5, 0], [10, 1, 1.5, 0.9, 0], [13, 2, 3, 0.95, 1]]
];
/** The chop: two short "cho", then "a-ku-chi" rolling into the next beat. [step, syllable, pitch] */
const CHOP: [number, string, number][] = [[8, 'cho', 66], [10, 'cho', 66], [13, 'a', 69], [14, 'ku', 66], [15, 'chi', 64]];
export const amapiano: Genre = {
  id: 'amapiano', name: 'Amapiano', bpm: 113, swing: 0.12, gain: 0.5, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = PIANO[p === 'b' ? (i >> 1) & 3 : (i >> 1) & 1];
    chord(out, r, 'pad', 0, c.keys, 0.26, 16);
    hits(out, r, 'shaker', range(0, 16, 2), 0.3, {}, 0.06);
    hits(out, r, 'shaker', range(1, 16, 2), 0.16, {}, 0.06);
    for (const s of p === 'b' ? [3, 6, 11, 14] : [3, 11]) chord(out, r, 'keys', s, c.keys, 0.34, 2, 0.04, 0.04);
    if (p !== 'intro') {
      let prev: number | undefined;
      for (const [s, which, len, vel, glide] of LOG[i & 1]) {
        const pitch = which === 0 ? c.lo : which === 1 ? c.hi : c.hi + 12;
        out.push({ step: s, voice: 'log', pitch, vel, len, from: glide && prev !== undefined && prev !== pitch ? prev : undefined });
        prev = pitch;
      }
    }
    if (p === 'b' || p === 'break' || (p === 'a' && i & 1)) for (const [s, syl, pitch] of CHOP) out.push({ step: s, voice: 'vox', pitch, syl, vel: 0.4, len: 1.5 });
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', [0, 4, 8, 12], 0.55);
      hits(out, r, 'block', [3, 10], 0.3, { pitch: 81 });
      hits(out, r, 'block', [7], 0.26, { pitch: 76 });
      hits(out, r, 'rim', [4, 12], 0.38);
    }
    if (p === 'b') { hits(out, r, 'openhat', [2, 6, 10, 14], 0.22); hits(out, r, 'clap', [12], 0.32); }
    if (fill(i) && p !== 'intro') hits(out, r, 'block', [12, 13, 14, 15], 0.28, { pitch: 81 });
    return out;
  }
};

// ---------- Synthwave: 100 BPM, D minor ----------
const WAVE = [
  { root: 38, notes: [57, 62, 65] }, // Dm
  { root: 34, notes: [58, 62, 65] }, // Bb
  { root: 41, notes: [57, 60, 65] }, // F
  { root: 36, notes: [55, 60, 64] } // C
];
const ARP = [0, 1, 2, 3, 4, 5, 4, 3, 1, 2, 3, 4, 5, 4, 3, 2];
const synthwave: Genre = {
  id: 'synthwave', name: 'Synthwave', bpm: 100, swing: 0, gain: 0.78, duck: true, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = WAVE[i & 3]; const cb = cycleBar(i);
    chord(out, r, 'pad', 0, c.notes, 0.45, 16);
    const pool = [...c.notes, ...c.notes.map(n => n + 12)];
    if (p === 'a') for (const s of range(0, 16, 2)) out.push({ step: s, voice: 'arp', pitch: pool[ARP[s]], vel: 0.22, len: 1.6 });
    if (p === 'b' || p === 'break') for (const s of range(0, 16)) out.push({ step: s, voice: 'arp', pitch: pool[ARP[s]], vel: 0.3, len: 0.8 });
    if (p !== 'break' && (p !== 'intro' || i >= 2)) for (const s of range(0, 16, 2)) out.push({ step: s, voice: 'bass', pitch: c.root + (s % 4 === 2 ? 12 : 0), vel: s % 4 ? 0.55 : 0.7, len: 1.6 });
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', p === 'b' ? [0, 8, 10] : [0, 8], 0.95);
      hits(out, r, 'gsnare', [4, 12], 0.85);
      hits(out, r, 'hat', range(0, 16, 2), 0.3);
    }
    if (fill(i) && p !== 'intro') hits(out, r, 'gsnare', cb === 31 ? [8, 10, 12, 14, 15] : [14, 15], 0.6);
    return out;
  }
};

// ---------- Bossa nova: 132 BPM, C major ----------
const BOSSA = [
  { bass: [48, 43], strings: [55, 59, 64], tune: [76, 71] }, // Cmaj7
  { bass: [50, 45], strings: [57, 60, 65], tune: [77, 74] }, // Dm7
  { bass: [43, 50], strings: [53, 59, 62], tune: [74, 71] }, // G7
  { bass: [48, 43], strings: [55, 59, 64], tune: [72, 79] }, // Cmaj7
  { bass: [45, 52], strings: [55, 60, 64], tune: [76, 72] }, // Am7
  { bass: [50, 45], strings: [57, 60, 66], tune: [78, 74] }, // D7
  { bass: [50, 45], strings: [57, 60, 65], tune: [77, 72] }, // Dm7
  { bass: [43, 50], strings: [53, 59, 62], tune: [71, 74] } // G7
];
const bossaNova: Genre = {
  id: 'bossa-nova', name: 'Bossa nova', bpm: 132, swing: 0.06, gain: 1.63, echo: 0.75,
  bar(i, r) {
    const out: Note[] = []; const p = part(i); const c = BOSSA[(i >> 1) & 7]; const first = (i & 1) === 0;
    hits(out, r, 'nylon', [0], 0.6, { pitch: c.bass[0], len: 7 }, 0.04);
    hits(out, r, 'nylon', [8], 0.55, { pitch: c.bass[1], len: 7 }, 0.04);
    for (const s of first ? [0, 3, 6, 10, 13] : [2, 6, 8, 12]) chord(out, r, 'nylon', s, c.strings, p === 'break' ? 0.35 : 0.45, 2.5, 0.03, 0.05);
    if (p !== 'intro' || i >= 2) hits(out, r, 'rim', first ? [0, 6, 12] : [4, 10], 0.45, {}, 0.03);
    if (p === 'a' || p === 'b') {
      hits(out, r, 'kick', [0, 8], 0.55, {}, 0.03);
      hits(out, r, 'kick', [6, 14], 0.3, {}, 0.03);
      for (const s of range(0, 16)) out.push({ step: s, voice: 'shaker', vel: (s % 2 ? 0.12 : 0.2) * (0.85 + 0.3 * r()) });
    }
    if (p === 'b' || p === 'break') {
      const [m1, m2] = c.tune;
      if (first) out.push({ step: 0, voice: 'flute', pitch: m1, vel: 0.35, len: 6 }, { step: 6, voice: 'flute', pitch: m2, vel: 0.3, len: 2 }, { step: 8, voice: 'flute', pitch: m1, vel: 0.35, len: 8 });
      else out.push({ step: 4, voice: 'flute', pitch: m2, vel: 0.35, len: 10 });
    }
    return out;
  }
};

// Afrobeats and Amapiano are out of the picker for now (2026-12-10). Add them back here to restore them.
export const GENRES: readonly Genre[] = [technoHouse, acousticIndie, lofi, synthwave, bossaNova];
export const genreById = (id: string) => GENRES.find(g => g.id === id);
