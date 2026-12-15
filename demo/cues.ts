import { duration, scenes } from './year.ts';

// The clock includes completed loops. Returning to automatic playback never seeks the recording.
export function nextCue(clock: number, minimumHold = 0) {
  const earliest = clock + minimumHold;
  const lap = Math.floor(earliest / duration) * duration;
  const next = scenes.find(({ at }) => lap + at > earliest + 0.001);
  return next ? lap + next.at : lap + duration;
}

// The local build includes a small envelope of the actual brass and percussion attacks.
export function accent(samples: string, seconds: number) {
  const frame = Math.floor(seconds * 100);
  let value = 0;
  for (let i = 0; i < 20; i++) {
    const level = parseInt(samples[frame - i], 16) || 0;
    value = Math.max(value, level * (1 - i / 20));
  }
  return Math.max(0, (value - 3) / 12);
}
