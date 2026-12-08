import type { CalendarCell, CoverageStatus } from './api.ts';

// Words and numbers. One table per state, used everywhere (data contract §5–6).

const number = new Intl.NumberFormat('en-GB');
export const n = (value: number) => number.format(value);
export const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;

const utcDate = (date: string) => new Date(`${date}T00:00:00Z`);
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const plainDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });
// Record times use the archive's time zone, set once by main.tsx from /api/snapshot.
let zone = 'UTC';
const zoned = (z: string) => ({
  clock: new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  stamp: new Intl.DateTimeFormat('en-GB', { timeZone: z, day: 'numeric', month: 'long', year: 'numeric' }),
  civil: new Intl.DateTimeFormat('en-CA', { timeZone: z })
});
let f = zoned(zone);
export function setTimeZone(next: string) { f = zoned(next); zone = next; }
/** "New York", "UTC": the last part of the IANA name. */
export const zoneName = () => zone.split('/').pop()!.replaceAll('_', ' ');

/** GitHub calendar dates are civil dates: formatted in UTC so no time-zone shift is applied. */
export const fullDate = (date: string) => longDate.format(utcDate(date)).replace(',', '');
export const shortDate = (date: string) => plainDate.format(utcDate(date));
export const month = (yyyyMm: string) => monthName.format(utcDate(`${yyyyMm}-01`));
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Record instants are shown in the archive's time zone. */
// Legacy name: the archive's time zone (settings.time_zone).
export const lagosTime = (utc: string) => f.clock.format(new Date(utc));
// Legacy name: the archive's time zone (settings.time_zone).
/** The archive's civil date (YYYY-MM-DD) of a UTC instant. */
export const lagosDate = (utc: string) => f.civil.format(new Date(utc));
// Legacy name: the archive's time zone (settings.time_zone).
export const lagosHour = (utc: string) => Number(lagosTime(utc).slice(0, 2));
export const sealed = (utc: string) => `${f.stamp.format(new Date(utc))}, ${lagosTime(utc)} ${zoneName()} time`;

export function shiftDay(date: string, days: number) {
  return new Date(utcDate(date).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export type Clock = 'github' | 'lagos';
export type CellState = 'count' | 'zero' | 'partial' | 'unavailable' | 'unobserved';

export function cellState(cell: CalendarCell, clock: Clock): CellState {
  if (clock === 'lagos') {
    if (cell.period.records.state === 'unobserved') return 'unobserved';
    if (cell.period.records.state === 'partial') return 'partial';
    return cell.activity.totalRecords > 0 ? 'count' : 'zero';
  }
  if (cell.period.calendar.state === 'unobserved') return 'unobserved';
  if (cell.calendar.status === 'partial') return 'partial';
  if (cell.calendar.status === 'unavailable' || cell.contributionCalendarCount === null) return 'unavailable';
  return cell.contributionCalendarCount > 0 ? 'count' : 'zero';
}

export const cellValue = (cell: CalendarCell, clock: Clock) =>
  clock === 'lagos' ? cell.activity.totalRecords : cell.contributionCalendarCount;

export function cellWords(cell: CalendarCell, clock: Clock) {
  const state = cellState(cell, clock);
  const value = cellValue(cell, clock) ?? 0;
  const unit = clock === 'lagos' ? 'record' : 'contribution';
  switch (state) {
    case 'count': return plural(value, unit);
    case 'zero': return clock === 'lagos' ? 'No records' : 'No contributions';
    case 'partial': return `${plural(value, unit)} so far`;
    case 'unavailable': return 'Not verified';
    case 'unobserved': return 'Not yet observed';
  }
}

export const clockName = (clock: Clock) => (clock === 'lagos' ? `Records on ${zoneName()} time` : 'GitHub contributions');

/** Record figure words (data contract §5.1). Returns the figure text; never prints 0 for unavailable. */
export function recordFigure(count: number, status: CoverageStatus) {
  if (status === 'unavailable') return 'Not recorded';
  if (status === 'partial') return `At least ${n(count)}`;
  return count === 0 ? 'None recorded' : n(count);
}
