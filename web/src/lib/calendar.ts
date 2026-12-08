import type { CSSProperties } from 'react';
import type { CalendarCell } from './api.ts';
import { cellState, cellValue } from './format.ts';
import type { Clock } from './format.ts';

// Year field colours and intensity ramps (design direction §4.2–4.3). Repeats every eight years.
const YEARS = [
  { field: '#00a3b4', ink: '#0a0a0a', ramp: ['#6fedfe', '#06c7dc', '#0497a7', '#04646f'] },
  { field: '#ffc21a', ink: '#0a0a0a', ramp: ['#ffd16b', '#dea80c', '#a97f05', '#705301'] },
  { field: '#0047ff', ink: '#ffffff', ramp: ['#c4d8ff', '#89b0ff', '#4f80eb', '#224fb5'] },
  { field: '#ff5fa2', ink: '#0a0a0a', ramp: ['#ffc5d7', '#ff82b1', '#d25186', '#9b1958'] },
  { field: '#007a4d', ink: '#ffffff', ramp: ['#5af9ae', '#1bd189', '#029f66', '#056942'] },
  { field: '#c6ef2f', ink: '#0a0a0a', ramp: ['#c5e85c', '#a0c12c', '#789300', '#4e6103'] },
  { field: '#2fb4ff', ink: '#0a0a0a', ramp: ['#b2defe', '#52bcfe', '#068fd1', '#025e8c'] },
  { field: '#ff6a13', ink: '#0a0a0a', ramp: ['#fecab5', '#fe8f5d', '#d65b1a', '#923801'] }
];

export const yearColour = (year: number) => YEARS[(((year - 2019) % 8) + 8) % 8];

/** Custom properties for a year's field and ramp, set once on a container. */
export function yearStyle(year: number): CSSProperties {
  const { field, ink, ramp } = yearColour(year);
  return { '--field': field, '--field-ink': ink, '--l1': ramp[0], '--l2': ramp[1], '--l3': ramp[2], '--l4': ramp[3] } as CSSProperties;
}

/** Sunday-first week index of each date. Week 0 holds 1 January. */
export function weekOf(date: string) {
  const jan1 = new Date(`${date.slice(0, 4)}-01-01T00:00:00Z`);
  const day = (new Date(`${date}T00:00:00Z`).getTime() - jan1.getTime()) / 86_400_000;
  return Math.floor((day + jan1.getUTCDay()) / 7);
}
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const leadingBlanks = (year: number) => new Date(Date.UTC(year, 0, 1)).getUTCDay();
export const weekCount = (year: number) => weekOf(`${year}-12-31`) + 1;

/** Week index of each month's first day, skipping labels closer than two weeks to the previous one. */
export function monthStarts(year: number) {
  const starts: { month: number; week: number }[] = [];
  for (let m = 0; m < 12; m++) {
    const week = weekOf(`${year}-${String(m + 1).padStart(2, '0')}-01`);
    if (!starts.length || week - starts[starts.length - 1].week >= 2) starts.push({ month: m, week });
  }
  return starts;
}

/**
 * Upper bound of each intensity level. 25th/50th/75th percentile (nearest rank) of positive values, then the
 * maximum. Fewer than four distinct values: one level per distinct value, ascending (data contract §1).
 */
export function thresholds(values: number[]) {
  const positive = values.filter(v => v > 0).sort((a, b) => a - b);
  const distinct = [...new Set(positive)];
  if (distinct.length < 4) return distinct;
  return [...[25, 50, 75].map(p => positive[Math.ceil((p / 100) * positive.length) - 1]), positive[positive.length - 1]];
}

/** Level 1–4 for a positive count. Counts above the top bound (another scope) take the top level. */
export function level(count: number, uppers: number[]) {
  const index = uppers.findIndex(upper => count <= upper);
  return index === -1 ? uppers.length : index + 1;
}

export function cellThresholds(cells: CalendarCell[], clock: Clock) {
  return thresholds(cells.filter(c => ['count', 'partial'].includes(cellState(c, clock))).map(c => cellValue(c, clock) ?? 0));
}

/** Count range per level for the legend; levels with an empty range are dropped. */
export const levelRanges = (uppers: number[]) =>
  uppers.map((upper, i) => ({ level: i + 1, from: (uppers[i - 1] ?? 0) + 1, to: upper })).filter(r => r.from <= r.to);
