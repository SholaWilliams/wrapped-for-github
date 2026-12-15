// Loopfolio A04: the typed read contract between the app and any reader (fixture now, worker later).
// Pure types and small checks. No network, no Node built-ins, no DOM. Keep it that way: the browser build rejects both.
import type { DailyAnalytics, HistoryCoverage, PeriodAnalytics } from '../../../src/analytics/types.ts';

/**
 * Private, in-memory metadata. Never put it in a URL, a log or a message to a third party.
 * `year` names the selected year as part of the identity. It does not limit which year a read may ask for.
 */
export type Context = {
  session: string;
  accountKey: string;
  scopeKey: string;
  generation: string;
  run: string;
  year: number;
  zone: string;
  cutoffUtc: string;
};

export const problemCodes = ['cancelled', 'expired', 'denied', 'partial', 'offline', 'quota', 'busy', 'invalid', 'rate', 'unavailable'] as const;
export type ProblemCode = typeof problemCodes[number];
export type Problem = { code: ProblemCode; retryAt?: string; source?: string };

/** One civil date of a year. The same projection the local server serves for the calendar grid. */
export type CalendarCell = Pick<DailyAnalytics, 'contributionCalendarCount'> & {
  period: { start: string; calendar: Pick<DailyAnalytics['period']['calendar'], 'state'>;
    records: Pick<DailyAnalytics['period']['records'], 'state'> };
  calendar: Pick<DailyAnalytics['calendar'], 'status'>;
  activity: Pick<DailyAnalytics['activity'], 'totalRecords'>;
};
export type Snapshot = Pick<HistoryCoverage, 'runId' | 'runState' | 'cutoffUtc' | 'discoveryVerified'> & { timeZone: string };

type None = Record<string, never>;
/** Session and period reads. Project, explore, composition and library reads are later tasks. */
export interface Operations {
  snapshot: { input: None; result: Snapshot };
  years: { input: None; result: number[] };
  year: { input: { year: number }; result: PeriodAnalytics };
  month: { input: { year: number; month: number }; result: PeriodAnalytics };
  day: { input: { date: string }; result: DailyAnalytics };
  calendar: { input: { year: number }; result: CalendarCell[] };
}
export type Operation = keyof Operations;

export type Request<K extends Operation = Operation> = {
  v: 1; id: string; context: Context; operation: K; input: Operations[K]['input'];
};
export type Reply<K extends Operation = Operation> =
  { v: 1; id: string; context: Context } & ({ result: Operations[K]['result'] } | { problem: Problem });

/** Answers one request. It must stop work when the signal aborts. */
export type Source = (request: Request, signal: AbortSignal) => Promise<Reply>;

export type ReadOptions = { signal?: AbortSignal };
export interface Reader {
  read<K extends Operation>(operation: K, input: Operations[K]['input'], options?: ReadOptions): Promise<Operations[K]['result']>;
}

export class ReadError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.code);
    this.problem = problem;
  }
}

export const sameContext = (a: Context, b: Context) =>
  a.session === b.session && a.accountKey === b.accountKey && a.scopeKey === b.scopeKey && a.generation === b.generation &&
  a.run === b.run && a.year === b.year && a.zone === b.zone && a.cutoffUtc === b.cutoffUtc;

const whole = (value: unknown, low: number, high: number) => Number.isInteger(value) && (value as number) >= low && (value as number) <= high;
const civilDate = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1000) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
};
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Returns true when the input has the exact own keys and bounds of the operation. Checked before a request leaves the app. */
export function validInput(operation: string, input: unknown): boolean {
  if (!isObject(input) || Array.isArray(input)) return false;
  // The key list is compared as a list, so one key named "month,year" cannot pass for two keys.
  const keys = JSON.stringify(Object.keys(input).sort());
  switch (operation) {
    case 'snapshot': case 'years': return keys === '[]';
    case 'year': case 'calendar': return keys === '["year"]' && whole(input.year, 1000, 9999);
    case 'month': return keys === '["month","year"]' && whole(input.year, 1000, 9999) && whole(input.month, 1, 12);
    case 'day': return keys === '["date"]' && civilDate(input.date);
    default: return false;
  }
}

const everyIndex = (list: unknown, test: (item: unknown) => boolean) => {
  if (!Array.isArray(list)) return false;
  for (let index = 0; index < list.length; index++) if (!(index in list) || !test(list[index])) return false;
  return true;
};

const text = (value: unknown) => typeof value === 'string';
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const countOrNull = (value: unknown) => value === null || count(value);

const states = ['complete', 'partial', 'unobserved'];
const statuses = ['verified', 'partial', 'unavailable'];
const pad = (value: number) => String(value).padStart(2, '0');
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The fields every period result (year, month, day) must carry. A shallow check: enough to stop a result of the wrong kind. */
function validPeriod(result: unknown, start: string, end: string): result is Record<string, unknown> {
  if (!isObject(result)) return false;
  const { period, calendar, activity, coverage, languages } = result;
  return isObject(period) && period.start === start && period.end === end &&
    isObject(period.calendar) && states.includes(period.calendar.state as string) &&
    isObject(period.records) && states.includes(period.records.state as string) &&
    isObject(calendar) && statuses.includes(calendar.status as string) && whole(calendar.expectedDays, 0, 400) && whole(calendar.verifiedDays, 0, 400) &&
    countOrNull(calendar.contributions) &&
    isObject(activity) && count(activity.totalRecords) &&
    isObject(coverage) && count(coverage.runId) && isObject(coverage.activity) && isObject(languages) && Array.isArray(result.repositories);
}

const validCell = (cell: unknown, date: string) => isObject(cell) && countOrNull(cell.contributionCalendarCount) &&
  isObject(cell.period) && cell.period.start === date && isObject(cell.period.calendar) && states.includes(cell.period.calendar.state as string) &&
  isObject(cell.period.records) && states.includes(cell.period.records.state as string) &&
  isObject(cell.calendar) && statuses.includes(cell.calendar.status as string) && isObject(cell.activity) && count(cell.activity.totalRecords);

/**
 * A shallow shape check of a result, tied to the request that asked for it.
 * A month request must get that month, a day request that day, a calendar request every date of that year in order.
 */
export function validResult(operation: string, input: Record<string, unknown>, result: unknown): boolean {
  switch (operation) {
    case 'snapshot': return isObject(result) && whole(result.runId, 0, Number.MAX_SAFE_INTEGER) && text(result.runState) &&
      text(result.cutoffUtc) && typeof result.discoveryVerified === 'boolean' && text(result.timeZone);
    case 'years': return everyIndex(result, year => whole(year, 1000, 9999));
    case 'year': return validPeriod(result, `${input.year}-01-01`, `${input.year}-12-31`) && !('contributionCalendarCount' in result);
    case 'month': {
      const year = input.year as number, month = input.month as number;
      return validPeriod(result, `${year}-${pad(month)}-01`, `${year}-${pad(month)}-${pad(lastDay(year, month))}`) &&
        !('contributionCalendarCount' in result);
    }
    case 'day': return validPeriod(result, input.date as string, input.date as string) && countOrNull(result.contributionCalendarCount) &&
      Array.isArray(result.commits);
    case 'calendar': {
      const year = input.year as number;
      const first = Date.UTC(year, 0, 1);
      const days = (Date.UTC(year + 1, 0, 1) - first) / 86_400_000;
      if (!Array.isArray(result) || result.length !== days) return false;
      for (let index = 0; index < days; index++) {
        if (!(index in result) || !validCell(result[index], new Date(first + index * 86_400_000).toISOString().slice(0, 10))) return false;
      }
      return true;
    }
    default: return false;
  }
}
