// A fictional, reproducible 2025. Keep native calendar dates independent of archive-zone records.
const DAY = 86400000;
export const highlight = 315; // 12 Nov
export const kinds = ['commits', 'pull requests', 'reviews', 'releases'] as const;
export const formatDate = (date: Date) =>
  date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
export const days = Array.from({ length: 365 }, (_, i) => ({
  date: new Date(Date.UTC(2025, 0, 1) + DAY * i),
  contributions: 0,
  records: [0, 0, 0, 0],
}));
let seed = 2025;
function random(n: number) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor((seed * n) / 4294967296);
}
const pool = days.filter((_, i) => i !== highlight);
for (let i = pool.length - 1; i > 0; i--) {
  const j = random(i + 1);
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const active = pool.slice(0, 213);
for (const d of active) d.contributions = 1;
days[highlight].contributions = 46;
for (let i = 0; i < 1455 - 46 - active.length; i++) active[random(active.length)].contributions++;
days[highlight].records = [23, 5, 4, 0];
[412, 86, 42, 8].forEach((total, k) => {
  for (let i = days[highlight].records[k]; i < total; i++) active[random(active.length)].records[k]++;
});
export const contributions = days.reduce((n, d) => n + d.contributions, 0);
export const activeDays = days.filter((d) => d.contributions > 0).length;
export const stats = kinds.map((kind, k) => ({
  kind,
  total: days.reduce((n, d) => n + d.records[k], 0),
  dates: days.filter((d) => d.records[k] > 0).length,
}));
export const months = Array.from({ length: 12 }, (_, m) => days.filter((d) => d.date.getUTCMonth() === m));
export const level = (value: number) =>
  value === 0 ? 0 : value < 5 ? 1 : value < 8 ? 2 : value < 11 ? 3 : 4;
export const scenes = [
  { at: 0, title: 'The year' },
  { at: 4.7, title: 'The day' },
  { at: 10.38, title: 'Commits' },
  { at: 13.1, title: 'Pull requests' },
  { at: 16.8, title: 'Reviews' },
  { at: 21.59, title: 'Releases' },
  { at: 26.7, title: 'The Ensemble' },
  { at: 33, title: 'The sleeve' },
];
export const duration = 38;
export const sceneAt = (time: number) => scenes.findLastIndex((s) => time >= s.at);
