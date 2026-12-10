// Stored music choice (R9.1). The playing state is never stored: music never starts by itself.
import { genreById } from './genres.ts';

export type MusicPrefs = { genre: string; volume: number };
export const PREFS_KEY = 'wrapped.music.v1';
export const DEFAULT_PREFS: MusicPrefs = { genre: 'techno-house', volume: 0.5 };

/** Each field falls back to its default on its own when it is missing or bad. */
export function parsePrefs(raw: string | null): MusicPrefs {
  let v: unknown = null;
  try { v = JSON.parse(raw ?? 'null'); } catch { /* bad JSON: defaults */ }
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof MusicPrefs, unknown>>;
  return {
    genre: typeof o.genre === 'string' && genreById(o.genre) ? o.genre : DEFAULT_PREFS.genre,
    volume: typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1 ? o.volume : DEFAULT_PREFS.volume
  };
}

export function loadPrefs(): MusicPrefs {
  try { return parsePrefs(localStorage.getItem(PREFS_KEY)); } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(p: MusicPrefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* storage blocked: the choice lasts for this visit only */ }
}
