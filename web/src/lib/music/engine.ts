// Background music engine (reports/public-release-plan.md R9): Web Audio synth voices, a look-ahead scheduler,
// play, pause, genre change and an offline render for previews. No audio files.
import { genreById, GENRES, rng } from './genres.ts';
import type { Genre, Note, Rng, Voice } from './genres.ts';

type Ctx = BaseAudioContext;
type Bus = { out: GainNode; dry: AudioNode; duck: GainNode; rev: AudioNode; echo: AudioNode; wobble: boolean };

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const SILENT = 0.0001;

// ---------- Shared buffers (one set per context) ----------
const caches = new WeakMap<Ctx, Map<string, AudioBuffer | Float32Array<ArrayBuffer>>>();
function cached<T extends AudioBuffer | Float32Array<ArrayBuffer>>(c: Ctx, key: string, make: () => T): T {
  let m = caches.get(c);
  if (!m) caches.set(c, (m = new Map()));
  let v = m.get(key) as T | undefined;
  if (!v) m.set(key, (v = make()));
  return v;
}
function noiseBuffer(c: Ctx) {
  return cached(c, 'noise', () => {
    const b = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  });
}
/** Room reverb impulse: stereo noise with an exponential tail, 1.8 s (cost grows with length). */
function impulse(c: Ctx) {
  return cached(c, 'ir', () => {
    const len = Math.floor(c.sampleRate * 1.8); const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.42)) * Math.min(1, i / (c.sampleRate * 0.012));
    }
    return b;
  });
}
/** Vinyl: sparse clicks over faint hiss, 4 s, looped by start offset. */
function crackleBuffer(c: Ctx) {
  return cached(c, 'crackle', () => {
    const b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] += (Math.random() * 2 - 1) * 0.012;
      if (Math.random() < 0.0004) {
        const amp = (0.25 + Math.random() * 0.75) * (Math.random() < 0.5 ? -1 : 1);
        for (let k = 0; k < 24 && i + k < d.length; k++) d[i + k] += amp * Math.exp(-k / 4);
      }
    }
    return b;
  });
}
function softClip(c: Ctx, drive = 2.2) {
  return cached(c, `tanh${drive}`, () => {
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 511.5 - 1) * drive) / Math.tanh(drive);
    return curve;
  });
}
/**
 * Plucked string (Karplus–Strong). Integer loop length; playbackRate tunes it exactly.
 * Steel is bright and long; nylon is darker and shorter.
 */
function stringBuffer(c: Ctx, pitch: number, nylon: boolean) {
  const sr = c.sampleRate; const f = hz(pitch);
  const n = Math.max(2, Math.floor(sr / f - 0.5));
  const buffer = cached(c, `${nylon ? 'n' : 's'}${pitch}`, () => {
    const len = Math.floor(sr * (nylon ? 2.4 : 3.2)); const b = c.createBuffer(1, len, sr); const d = b.getChannelData(0);
    const bright = nylon ? 0.32 : 0.72; const loss = nylon ? 0.9955 : 0.9975;
    let lp = 0; let mean = 0;
    for (let i = 0; i < n; i++) { lp += bright * (Math.random() * 2 - 1 - lp); d[i] = lp; mean += lp / n; }
    let peak = 0;
    for (let i = 0; i < n; i++) { d[i] -= mean; peak = Math.max(peak, Math.abs(d[i])); }
    for (let i = 0; i < n; i++) d[i] /= peak || 1;
    d[n] = d[0] * loss * 0.5;
    for (let i = n + 1; i < len; i++) d[i] = loss * 0.5 * (d[i - n] + d[i - n - 1]);
    return b;
  });
  return { buffer, rate: f / (sr / (n + 0.5)) };
}

// ---------- Node helpers ----------
function gain(c: Ctx, v = 0) { const g = c.createGain(); g.gain.value = v; return g; }
// Filter sweeps update once per 128-sample block (k-rate): per-sample updates cost about 5 times more in Chrome, and the ear cannot tell.
function filter(c: Ctx, type: BiquadFilterType, f: number, q = 0.7) {
  const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.frequency.automationRate = 'k-rate'; return b;
}
function osc(c: Ctx, type: OscillatorType, f: number, t: number, end: number) {
  const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); o.stop(end); return o;
}
function noise(c: Ctx, t: number, end: number) {
  const s = c.createBufferSource(); s.buffer = noiseBuffer(c); s.loop = true; s.start(t, Math.random() * 0.9); s.stop(end); return s;
}
/** Rises to `peak` over `a` seconds, then falls exponentially to silence over `d` seconds. */
function perc(g: GainNode, t: number, peak: number, a: number, d: number) {
  const p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a); p.exponentialRampToValueAtTime(SILENT, t + a + d);
}
/** Attack, hold for `dur`, then release (time constant `r`). Returns the time the voice can stop. */
function held(g: GainNode, t: number, peak: number, a: number, dur: number, r: number) {
  const p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a); p.setTargetAtTime(0, t + Math.max(a, dur), r);
  return t + Math.max(a, dur) + r * 6;
}
/** Connects each node to the next; the last may be an AudioParam (modulation). */
function chain(...nodes: (AudioNode | AudioParam)[]) {
  for (let k = 0; k < nodes.length - 1; k++) {
    const from = nodes[k] as AudioNode; const to = nodes[k + 1];
    if (to instanceof AudioParam) from.connect(to); else from.connect(to);
  }
}
function sends(c: Ctx, from: AudioNode, b: Bus, rev: number, echo = 0) {
  if (rev) chain(from, gain(c, rev), b.rev);
  if (echo) chain(from, gain(c, echo), b.echo);
}
function panned(c: Ctx, from: AudioNode, pan: number) { const p = c.createStereoPanner(); p.pan.value = pan; from.connect(p); return p; }

// ---------- Voices ----------
type Play = (c: Ctx, t: number, vel: number, dur: number, b: Bus, pitch: number, n: Note) => void;
const FORMANTS: Record<string, [number, number]> = { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [450, 800], u: [325, 700] };

const VOICE: Record<Voice, Play> = {
  kick(c, t, vel, _d, b) {
    const o = osc(c, 'sine', 150, t, t + 0.5); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    const g = gain(c); perc(g, t, vel, 0.002, 0.42); chain(o, g, b.dry);
    const k = gain(c); perc(k, t, vel * 0.22, 0.0005, 0.012); chain(noise(c, t, t + 0.03), filter(c, 'highpass', 2500), k, b.dry);
  },
  snare(c, t, vel, _d, b) {
    const g = gain(c); perc(g, t, vel * 0.55, 0.001, 0.17); chain(noise(c, t, t + 0.25), filter(c, 'highpass', 1500), g, b.dry); sends(c, g, b, 0.18);
    const tg = gain(c); perc(tg, t, vel * 0.4, 0.001, 0.08);
    const o = osc(c, 'triangle', 190, t, t + 0.15); o.frequency.exponentialRampToValueAtTime(160, t + 0.08); chain(o, tg, b.dry);
  },
  gsnare(c, t, vel, _d, b) {
    // Gated: the noise holds flat, then cuts hard, with a large room behind it.
    const g = gain(c); const p = g.gain;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(vel * 0.6, t + 0.002); p.linearRampToValueAtTime(vel * 0.42, t + 0.2); p.linearRampToValueAtTime(0, t + 0.23);
    chain(noise(c, t, t + 0.3), filter(c, 'bandpass', 1900, 0.6), g, b.dry); sends(c, g, b, 0.45);
    const tg = gain(c); perc(tg, t, vel * 0.45, 0.001, 0.09); chain(osc(c, 'triangle', 180, t, t + 0.15), tg, b.dry);
  },
  clap(c, t, vel, _d, b) {
    const g = gain(c); const p = g.gain; p.setValueAtTime(0, t);
    for (let k = 0; k < 3; k++) { p.setValueAtTime(vel * 0.75, t + k * 0.011); p.exponentialRampToValueAtTime(vel * 0.12, t + k * 0.011 + 0.009); }
    p.setValueAtTime(vel * 0.65, t + 0.033); p.exponentialRampToValueAtTime(SILENT, t + 0.2);
    chain(noise(c, t, t + 0.25), filter(c, 'bandpass', 1250, 1.1), g, b.dry); sends(c, g, b, 0.22);
  },
  hat(c, t, vel, _d, b) { const g = gain(c); perc(g, t, vel * 0.32, 0.001, 0.045); chain(noise(c, t, t + 0.08), filter(c, 'highpass', 7800), g, panned(c, g, 0.15), b.dry); },
  openhat(c, t, vel, _d, b) { const g = gain(c); perc(g, t, vel * 0.26, 0.002, 0.28); chain(noise(c, t, t + 0.35), filter(c, 'highpass', 7200), g, panned(c, g, -0.15), b.dry); },
  shaker(c, t, vel, _d, b) {
    const g = gain(c); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.3, t + 0.012); g.gain.exponentialRampToValueAtTime(SILENT, t + 0.075);
    chain(noise(c, t, t + 0.1), filter(c, 'bandpass', 5600, 0.9), g, panned(c, g, 0.25), b.dry);
  },
  tamb(c, t, vel, _d, b) {
    const g = gain(c); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.32, t + 0.004); g.gain.exponentialRampToValueAtTime(SILENT, t + 0.17);
    chain(noise(c, t, t + 0.2), filter(c, 'bandpass', 9000, 1.4), g, panned(c, g, -0.3), b.dry); sends(c, g, b, 0.1);
  },
  rim(c, t, vel, _d, b) {
    const g = gain(c); perc(g, t, vel * 0.42, 0.0005, 0.035); chain(osc(c, 'sine', 1700, t, t + 0.06), g, b.dry);
    const n = gain(c); perc(n, t, vel * 0.3, 0.0005, 0.02); chain(noise(c, t, t + 0.04), filter(c, 'bandpass', 2600, 3), n, b.dry); sends(c, g, b, 0.12);
  },
  block(c, t, vel, _d, b, pitch) {
    const f = hz(pitch);
    const g = gain(c); perc(g, t, vel * 0.5, 0.0005, 0.09); chain(osc(c, 'sine', f, t, t + 0.12), g, panned(c, g, 0.2), b.dry);
    const h = gain(c); perc(h, t, vel * 0.14, 0.0005, 0.03); chain(osc(c, 'sine', f * 2.71, t, t + 0.05), h, b.dry); sends(c, g, b, 0.14);
  },
  conga(c, t, vel, _d, b, pitch) {
    const f = hz(pitch); const o = osc(c, 'sine', f * 1.15, t, t + 0.3); o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
    const g = gain(c); perc(g, t, vel * 0.7, 0.002, 0.22); chain(o, g, panned(c, g, pitch > 60 ? 0.3 : -0.25), b.dry);
    const s = gain(c); perc(s, t, vel * 0.2, 0.0005, 0.02); chain(noise(c, t, t + 0.04), filter(c, 'bandpass', f * 4, 2), s, b.dry); sends(c, g, b, 0.1);
  },
  log(c, t, vel, dur, b, pitch, n) {
    // Log drum: a low sine with a hard knock on the attack and drive for growl (small speakers hear its harmonics).
    // A note with `from` glides up or down from the previous note: the glide gives the punch, not the level.
    const f = hz(pitch); const ring = Math.min(dur, 0.9); const end = t + ring + 0.6;
    const o = osc(c, 'sine', f, t, end); const p = o.frequency;
    if (n.from !== undefined) { p.setValueAtTime(hz(n.from), t); p.exponentialRampToValueAtTime(f, t + 0.09); }
    else { p.setValueAtTime(f * 1.5, t); p.exponentialRampToValueAtTime(f, t + 0.03); }
    const g = gain(c); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.8, t + 0.003); g.gain.setTargetAtTime(0, t + 0.003, ring / 2);
    const drive = c.createWaveShaper(); drive.curve = softClip(c, 3.2);
    chain(o, g, drive, filter(c, 'lowpass', 2200), b.dry);
    const k = gain(c); perc(k, t, vel * 0.35, 0.0005, 0.03); chain(osc(c, 'sine', f * 3.1, t, t + 0.05), k, b.dry);
    const click = gain(c); perc(click, t, vel * 0.12, 0.0005, 0.008); chain(noise(c, t, t + 0.02), filter(c, 'bandpass', 2500, 1), click, b.dry);
  },
  fretbass(c, t, vel, dur, b, pitch, n) {
    // Fingered electric bass plucked over the neck: round and warm, soft attack, slides along the string between notes.
    const f = hz(pitch); const end = t + dur + 0.4;
    const g = gain(c); const a = g.gain;
    a.setValueAtTime(0, t); a.linearRampToValueAtTime(vel * 0.69, t + 0.012); a.setTargetAtTime(vel * 0.46, t + 0.012, 0.25); a.setTargetAtTime(0, t + dur, 0.05);
    // The string tone between 200 and 800 Hz is what phones and laptops play; they lose the 50-90 Hz fundamentals.
    const lp = filter(c, 'lowpass', 1200, 0.6); lp.frequency.setTargetAtTime(650, t + 0.02, 0.15);
    for (const [type, m, level] of [['triangle', 1, 1], ['sine', 1, 0.5], ['sawtooth', 1, 0.25], ['sine', 3, 0.16], ['sine', 4, 0.13], ['sine', 5, 0.07]] as const) {
      const o = osc(c, type, f * m, t, end);
      if (n.from !== undefined) { o.frequency.setValueAtTime(hz(n.from) * m, t); o.frequency.exponentialRampToValueAtTime(f * m, t + 0.07); }
      chain(o, gain(c, level), lp);
    }
    chain(lp, g, b.duck);
  },
  piano(c, t, vel, dur, b, pitch) {
    // Acoustic piano, roughly: four slightly stretched partials (high ones die first), a detuned second string and a soft hammer.
    const f = hz(pitch); const out = gain(c, 1); const end = t + dur + 0.6;
    for (const [m, amp, d] of [[1, 1, 2.2], [2, 0.45, 1.3], [3, 0.22, 0.8], [4, 0.12, 0.5]]) {
      const g = gain(c); const a = g.gain;
      a.setValueAtTime(0, t); a.linearRampToValueAtTime(vel * amp * 0.14, t + 0.003); a.setTargetAtTime(0, t + 0.003, d / 3); a.setTargetAtTime(0, t + dur, 0.09);
      const fm = f * m * (1 + 0.0004 * m * m);
      osc(c, 'sine', fm, t, end).connect(g);
      if (m === 1) osc(c, 'sine', fm * 1.0015, t, end).connect(g);
      g.connect(out);
    }
    const h = gain(c); perc(h, t, vel * 0.04, 0.001, 0.012); chain(noise(c, t, t + 0.03), filter(c, 'bandpass', 2200, 1), h, out);
    chain(out, panned(c, out, (Math.random() - 0.5) * 0.3), b.dry); sends(c, out, b, 0.22);
  },
  ocarina(c, t, vel, dur, b, pitch) {
    // Choppy ocarina: a sine with a few overtones for bite, a fast attack, a breath "chiff" and almost no sustain.
    const f = hz(pitch); const g = gain(c); const a = g.gain; const end = t + dur + 0.3;
    a.setValueAtTime(0, t); a.linearRampToValueAtTime(vel * 0.75, t + 0.006); a.setTargetAtTime(0, t + dur, 0.025);
    osc(c, 'sine', f, t, end).connect(g); chain(osc(c, 'sine', f * 2, t, end), gain(c, 0.3), g); chain(osc(c, 'sine', f * 3, t, end), gain(c, 0.1), g);
    chain(noise(c, t, t + 0.05), filter(c, 'bandpass', f * 3, 2), gain(c, 0.12), g);
    g.connect(b.dry); sends(c, g, b, 0.3);
  },
  vox(c, t, vel, dur, b, pitch, n) {
    // Voice-like synth chop, no words: a buzz through two vowel formants, with a noise consonant in front ("ch" or "k").
    const syl = n.syl ?? 'a'; const [f1, f2] = FORMANTS[syl[syl.length - 1]] ?? FORMANTS.a;
    const ch = syl.startsWith('ch'); const cons = ch ? 0.035 : syl.startsWith('k') ? 0.012 : 0;
    if (cons) { const cg = gain(c); perc(cg, t, vel * 0.25, 0.002, cons); chain(noise(c, t, t + cons + 0.02), filter(c, ch ? 'highpass' : 'bandpass', ch ? 3000 : 1800, 1), cg, b.dry); }
    const v = t + cons * 0.7; const f = hz(pitch); const len = Math.min(dur, 0.22); const end = v + len + 0.2;
    const src = osc(c, 'sawtooth', f, v, end); src.frequency.setValueAtTime(f * 1.03, v); src.frequency.exponentialRampToValueAtTime(f, v + 0.04);
    const g = gain(c); g.gain.setValueAtTime(0, v); g.gain.linearRampToValueAtTime(vel * 0.5, v + 0.008); g.gain.setTargetAtTime(0, v + len * 0.6, 0.04);
    for (const [ff, q, amp] of [[f1, 6, 1], [f2, 8, 0.6]]) chain(src, filter(c, 'bandpass', ff, q), gain(c, amp), g);
    chain(g, panned(c, g, -0.15), b.dry); sends(c, g, b, 0.25, 0.2);
  },
  bass(c, t, vel, dur, b, pitch) {
    const f = hz(pitch); const g = gain(c); const end = held(g, t, vel * 0.4, 0.005, dur, 0.03);
    const lp = filter(c, 'lowpass', 200 + vel * 1300, 2.5); lp.frequency.setTargetAtTime(240, t, 0.09);
    osc(c, 'sawtooth', f, t, end).connect(lp); osc(c, 'sawtooth', f * 1.006, t, end).connect(lp);
    chain(lp, g, b.duck);
  },
  sub(c, t, vel, dur, b, pitch) {
    const f = hz(pitch); const g = gain(c); const end = held(g, t, vel * 0.6, 0.008, dur, 0.06);
    osc(c, 'sine', f, t, end).connect(g); chain(osc(c, 'triangle', f, t, end), gain(c, 0.3), g); g.connect(b.duck);
  },
  steel(c, t, vel, dur, b, pitch) { pluck(c, t, vel * 0.5, dur, b, pitch, false); },
  nylon(c, t, vel, dur, b, pitch) { pluck(c, t, vel * 0.6, dur, b, pitch, true); },
  keys(c, t, vel, dur, b, pitch) {
    // Electric piano: two-operator FM (tone) plus a short high "tine" partial on the attack.
    const f = hz(pitch); const g = gain(c); const p = g.gain; const end = t + dur + 0.8;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(vel * 0.32, t + 0.004); p.setTargetAtTime(vel * 0.1, t + 0.004, 0.9); p.setTargetAtTime(0, t + dur, 0.14);
    const car = osc(c, 'sine', f, t, end);
    const mod = osc(c, 'sine', f, t, end); const mi = gain(c); mi.gain.setValueAtTime(f * 1.3 * vel, t); mi.gain.setTargetAtTime(f * 0.12, t, 0.35);
    const tine = osc(c, 'sine', f * 14, t, t + 0.1); const ti = gain(c); perc(ti, t, f * 0.35 * vel, 0.0005, 0.05);
    chain(mod, mi, car.frequency); chain(tine, ti, car.frequency);
    if (b.wobble) { const lfo = osc(c, 'sine', 0.55, t, end); chain(lfo, gain(c, 9), car.detune); }
    chain(car, g, panned(c, g, (Math.random() - 0.5) * 0.3), b.dry); sends(c, g, b, 0.22, 0.08);
  },
  stab(c, t, vel, _d, b, pitch) {
    const f = hz(pitch); const g = gain(c); perc(g, t, vel * 0.24, 0.002, 0.22);
    const lp = filter(c, 'lowpass', 2400, 1.5); lp.frequency.setTargetAtTime(600, t, 0.06);
    osc(c, 'sawtooth', f, t, t + 0.3).connect(lp); osc(c, 'sawtooth', f * 1.008, t, t + 0.3).connect(lp);
    chain(lp, g, b.duck); sends(c, g, b, 0.22, 0.28);
  },
  pad(c, t, vel, dur, b, pitch) {
    const f = hz(pitch); const g = gain(c); const p = g.gain; const end = t + dur + 2;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(vel * 0.075, t + 0.35); p.setTargetAtTime(0, t + dur, 0.35);
    const lp = filter(c, 'lowpass', 1000, 0.5);
    for (const d of [1, 1.0045, 0.9955]) osc(c, 'sawtooth', f * d, t, end).connect(lp);
    chain(lp, g, b.duck); sends(c, g, b, 0.4);
  },
  arp(c, t, vel, dur, b, pitch) {
    const g = gain(c); perc(g, t, vel * 0.16, 0.002, Math.min(dur, 0.25));
    chain(osc(c, 'square', hz(pitch), t, t + 0.35), filter(c, 'lowpass', 2600), g, panned(c, g, (Math.random() - 0.5) * 0.6), b.dry); sends(c, g, b, 0.15, 0.45);
  },
  glock(c, t, vel, _d, b, pitch) {
    const f = hz(pitch); const out = gain(c, 1);
    for (const [m, v, d] of [[1, 0.3, 1.3], [2.76, 0.08, 0.4], [5.4, 0.04, 0.15]]) { const g = gain(c); perc(g, t, vel * v, 0.001, d); chain(osc(c, 'sine', f * m, t, t + d + 0.05), g, out); }
    chain(out, panned(c, out, 0.2), b.dry); sends(c, out, b, 0.3, 0.12);
  },
  flute(c, t, vel, dur, b, pitch) {
    const f = hz(pitch); const g = gain(c); const end = held(g, t, vel * 0.22, 0.07, dur, 0.12);
    const o = osc(c, 'sine', f, t, end); chain(osc(c, 'triangle', f * 2, t, end), gain(c, 0.08), g);
    const vib = gain(c); vib.gain.setValueAtTime(0, t); vib.gain.linearRampToValueAtTime(12, t + 0.35); chain(osc(c, 'sine', 5, t, end), vib, o.detune);
    o.connect(g);
    const air = gain(c, vel * 0.025); chain(noise(c, t, end), filter(c, 'bandpass', f * 2, 1.5), air, g);
    chain(g, panned(c, g, -0.15), b.dry); sends(c, g, b, 0.3, 0.1);
  },
  crackle(c, t, vel, dur, b) {
    const s = c.createBufferSource(); s.buffer = crackleBuffer(c); s.loop = true; s.start(t, Math.random() * 3); s.stop(t + dur);
    chain(s, filter(c, 'highpass', 400), gain(c, vel * 0.5), b.dry);
  }
};

function pluck(c: Ctx, t: number, vel: number, dur: number, b: Bus, pitch: number, nylon: boolean) {
  const { buffer, rate } = stringBuffer(c, pitch, nylon);
  const s = c.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.start(t);
  const g = gain(c, vel); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + dur, nylon ? 0.12 : 0.08);
  s.stop(Math.min(t + buffer.duration / rate, t + dur + 1));
  chain(s, filter(c, 'highpass', 70), g, panned(c, g, (Math.random() - 0.5) * 0.4), b.dry); sends(c, g, b, nylon ? 0.2 : 0.12);
}

// ---------- Buses and scheduling ----------
function makeBus(c: Ctx, g: Genre, dest: AudioNode): Bus {
  const out = gain(c, 0); out.connect(dest);
  const level = gain(c, g.gain);
  if (g.lowpass) chain(level, filter(c, 'lowpass', g.lowpass, 0.5), out); else level.connect(out);
  const duck = gain(c, 1); duck.connect(level);
  const rev = gain(c, 1); const conv = c.createConvolver(); conv.buffer = impulse(c); chain(rev, conv, gain(c, 0.7), level);
  const echo = gain(c, 1); const delay = c.createDelay(2); delay.delayTime.value = (g.echo ?? 0.75) * 60 / g.bpm;
  const loop = filter(c, 'lowpass', 3000); const fb = gain(c, 0.35);
  chain(echo, delay, loop, fb, delay); chain(loop, gain(c, 0.5), level);
  return { out, dry: level, duck, rev, echo, wobble: Boolean(g.wobble) };
}

/**
 * A note's own inputs to the bus, cut off once the note is over. Chrome keeps processing finished nodes
 * while they stay connected, so without this the cost grows with every note played (7x in a 20 s test).
 * TAIL is how long each voice sounds after its length; the reverb and echo tails live in the bus.
 */
const TAIL: Record<Voice, number> = {
  kick: 0.5, snare: 0.3, gsnare: 0.35, clap: 0.25, hat: 0.1, openhat: 0.35, shaker: 0.1, tamb: 0.2, rim: 0.1, block: 0.15, conga: 0.3,
  log: 1.5, fretbass: 0.45, piano: 0.7, ocarina: 0.45, vox: 0.6, bass: 0.2, sub: 0.4, steel: 1.05, nylon: 1.05, keys: 0.9, stab: 0.35, pad: 2.1, arp: 0.4, glock: 1.4, flute: 0.8, crackle: 0.05
};
function noteBus(c: Ctx, b: Bus, t: number, end: number): Bus {
  const ports: GainNode[] = [];
  const port = (to: AudioNode) => { const g = gain(c, 1); g.connect(to); ports.push(g); return g; };
  let dry: GainNode | undefined, duck: GainNode | undefined, rev: GainNode | undefined, echo: GainNode | undefined;
  const nb: Bus = {
    out: b.out, wobble: b.wobble,
    get dry() { return (dry ??= port(b.dry)); },
    get duck() { return (duck ??= port(b.duck)); },
    get rev() { return (rev ??= port(b.rev)); },
    get echo() { return (echo ??= port(b.echo)); }
  };
  const timer = c.createConstantSource(); timer.offset.value = 0; timer.connect(nb.dry);
  timer.onended = () => { for (const p of ports) p.disconnect(); };
  timer.start(t); timer.stop(end);
  return nb;
}

type Lane = { genre: Genre; bus: Bus; bar: number; next: number; r: Rng };
const barLength = (g: Genre) => 240 / g.bpm;

function scheduleBar(c: Ctx, lane: Lane) {
  const g = lane.genre; const step = barLength(g) / 16;
  for (const n of g.bar(lane.bar, lane.r)) {
    const t = lane.next + (n.step + (Math.floor(n.step) % 2 ? g.swing : 0)) * step;
    const dur = (n.len ?? 1) * step;
    VOICE[n.voice](c, t, n.vel, dur, noteBus(c, lane.bus, t, t + dur + TAIL[n.voice]), n.pitch ?? 60, n);
    if (n.voice === 'kick' && g.duck) { const d = lane.bus.duck.gain; d.setTargetAtTime(0.3, t, 0.004); d.setTargetAtTime(1, t + 0.05, 0.08); }
  }
  lane.next += barLength(g); lane.bar++;
}

function masterChain(c: Ctx, volume: number) {
  const master = gain(c, volume * volume);
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
  chain(master, comp, c.destination);
  return master;
}
function lane(c: Ctx, g: Genre, dest: AudioNode, at: number, fade: number): Lane {
  const bus = makeBus(c, g, dest);
  bus.out.gain.setValueAtTime(0, at); bus.out.gain.linearRampToValueAtTime(1, at + fade);
  return { genre: g, bus, bar: 0, next: at, r: rng(0x9e3779b9 ^ g.bpm) };
}
const fallback = (id: string) => genreById(id) ?? GENRES[0];

/** The app's player. Create it inside a click: browsers start audio only after a user gesture. */
export class Player {
  private c: AudioContext | null = null;
  private master: GainNode | null = null;
  private lanes: Lane[] = [];
  private timer = 0;
  private genre: Genre;
  private volume: number;

  constructor(genreId: string, volume: number) { this.genre = fallback(genreId); this.volume = volume; }

  async play() {
    if (!this.c) {
      this.c = new AudioContext({ latencyHint: 'playback' });
      this.master = masterChain(this.c, this.volume);
      this.lanes = [lane(this.c, this.genre, this.master, this.c.currentTime + 0.1, 0.05)];
    }
    await this.c.resume();
    this.timer ||= window.setInterval(() => this.tick(), 50);
    this.tick();
  }

  /** Freezes the audio clock: Play continues from the same point. */
  async pause() { await this.c?.suspend(); }

  setGenre(id: string) {
    const g = fallback(id);
    if (g === this.genre) return;
    this.genre = g;
    const c = this.c; const master = this.master;
    if (!c || !master) return;
    const now = c.currentTime;
    for (const old of this.lanes) {
      old.bus.out.gain.cancelScheduledValues(now); old.bus.out.gain.setTargetAtTime(0, now, 0.15);
      window.setTimeout(() => old.bus.out.disconnect(), 1500);
    }
    this.lanes = [lane(c, g, master, now + 0.05, 0.6)];
    this.tick();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.c && this.master) this.master.gain.setTargetAtTime(v * v, this.c.currentTime, 0.05);
  }

  private tick() {
    const c = this.c;
    if (!c || c.state !== 'running') return;
    // A hidden tab runs timers less often, so it schedules further ahead.
    const ahead = document.hidden ? 1.2 : 0.25;
    for (const l of this.lanes) {
      // After a long stall, skip whole bars instead of playing a late burst; the beat grid stays.
      while (l.next + barLength(l.genre) < c.currentTime) { l.next += barLength(l.genre); l.bar++; }
      while (l.next < c.currentTime + ahead) scheduleBar(c, l);
    }
  }
}

/** Renders a genre offline (previews and loudness checks). */
export function render(id: string, seconds: number, volume = 0.8, sampleRate = 44100): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const l = lane(c, fallback(id), masterChain(c, volume), 0, 0.001);
  // Schedule one bar at a time, like live play. All notes at once make Chrome process every node in every block.
  scheduleBar(c, l);
  const len = barLength(l.genre);
  for (let t = len - 0.25; t < seconds; t += len) {
    c.suspend(Math.floor(t * sampleRate / 128) * 128 / sampleRate).then(() => { scheduleBar(c, l); c.resume(); });
  }
  return c.startRendering();
}
