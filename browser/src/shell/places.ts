// Loopfolio B01: places inside the private shell, and the opaque handles that return to them.
// The browser history entry holds only a random handle. The place it stands for lives in memory.
// A reload or an eviction loses the place, never the user's data, and the shell then shows a safe entry.

export type View = 'entry' | 'chapters' | 'chapter';

export type Place = {
  view: View;
  chapter: number;
  /** The selected day, or null when no day is open. */
  day: string | null;
  /** The week the slider shows. Restored with the place. */
  week: number;
  /** The id of the control that gets focus when this place is shown again. */
  focus: string | null;
  scroll: number;
};

export const entryPlace: Place = { view: 'entry', chapter: 0, day: null, week: 0, focus: null, scroll: 0 };

export interface HandleStore {
  save(place: Place): string;
  /** A copy of the place, or undefined when the handle is unknown, evicted, or not a handle at all. */
  read(handle: unknown): Place | undefined;
  update(handle: string, patch: Partial<Place>): void;
  readonly size: number;
}

const randomId = () => {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(36).padStart(2, '0')).join('');
};

export function createHandleStore(options: { limit?: number; makeId?: () => string } = {}): HandleStore {
  const limit = options.limit ?? 100;
  const makeId = options.makeId ?? randomId;
  const places = new Map<string, Place>();
  // Reading or updating a place marks it as recent, so the places in use stay and the oldest unused ones go first.
  const touch = (handle: string, place: Place) => { places.delete(handle); places.set(handle, place); };
  return {
    save(place) {
      let handle = makeId();
      while (places.has(handle)) handle = makeId(); // An id is never reused for another place.
      places.set(handle, { ...place });
      // The least recently used places go first. A handle that fell out of the store reads as lost.
      while (places.size > limit) places.delete(places.keys().next().value!);
      return handle;
    },
    read(handle) {
      const place = typeof handle === 'string' ? places.get(handle) : undefined;
      if (place) touch(handle as string, place);
      return place && { ...place };
    },
    update(handle, patch) {
      const place = places.get(handle);
      if (place) touch(handle, { ...place, ...patch });
    },
    get size() { return places.size; }
  };
}
