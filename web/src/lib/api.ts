import type {
  AllTimeAnalytics, CodeComposition, CommitLines, DailyAnalytics, HistoryCoverage, PeriodAnalytics, RepositoryAnalytics, RepositoryComposition,
  YearComparison
} from '../../../src/analytics/types.ts';

export type * from '../../../src/analytics/types.ts';

/** Server projection of DailyAnalytics fields, one per civil date (data contract §2.1). */
export type CalendarCell = Pick<DailyAnalytics, 'contributionCalendarCount'> & {
  period: { start: string; calendar: Pick<DailyAnalytics['period']['calendar'], 'state'>;
    records: Pick<DailyAnalytics['period']['records'], 'state'> };
  calendar: Pick<DailyAnalytics['calendar'], 'status'>;
  activity: Pick<DailyAnalytics['activity'], 'totalRecords'>;
};
export type Snapshot = Pick<HistoryCoverage, 'runId' | 'runState' | 'cutoffUtc' | 'discoveryVerified'> & { timeZone?: string };
export type Repositories = { mostActive: RepositoryAnalytics[]; longestHistory: RepositoryAnalytics[] };

export class ApiError extends Error {
  status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

// The server snapshot never changes inside one page session, so entries never expire. Failures are dropped for retry.
const cache = new Map<string, Promise<unknown>>();

function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  let entry = cache.get(key) as Promise<T> | undefined;
  if (!entry) {
    entry = make();
    entry.catch(() => cache.delete(key));
    cache.set(key, entry);
  }
  return entry;
}

// The server re-reads the history after a sync and raises X-History-Version. A page that saw another version reloads,
// so cached and fresh responses never mix two snapshots.
let historyVersion: string | null = null;
function checkVersion(response: Response) {
  const version = response.headers.get('x-history-version');
  if (!version) return;
  if (historyVersion !== null && version !== historyVersion) location.reload();
  historyVersion = version;
}

export const resource = <T,>(path: string) => cached<T>(path, () =>
  fetch(path, { headers: { accept: 'application/json' } }).then(async response => {
    checkVersion(response);
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new ApiError(response.status, body.error ?? 'INTERNAL');
    }
    return response.json() as Promise<T>;
  }, () => { throw new ApiError(0, 'SERVER_NOT_RUNNING'); }));

export const api = {
  snapshot: () => resource<Snapshot>('/api/snapshot'),
  years: () => resource<number[]>('/api/years'),
  allTime: () => resource<AllTimeAnalytics>('/api/all-time'),
  year: (year: number) => resource<PeriodAnalytics>(`/api/years/${year}`),
  day: (date: string) => resource<DailyAnalytics>(`/api/days/${date}`),
  calendar: (year: number) => resource<CalendarCell[]>(`/api/calendar/${year}`),
  repositories: () => resource<Repositories>('/api/repositories'),
  repository: (id: number) => resource<RepositoryAnalytics>(`/api/repositories/${id}`),
  month: (year: number, month: number) => resource<PeriodAnalytics>(`/api/months/${year}/${String(month).padStart(2, '0')}`),
  /** earlier < later, or the server answers 400 INVALID_REQUEST. */
  compare: (earlier: number, later: number) => resource<YearComparison>(`/api/compare/${earlier}/${later}`),
  compositionMonth: (year: number, month: number) => resource<CodeComposition>(`/api/composition/months/${year}/${String(month).padStart(2, '0')}`),
  /** Every year's calendar, in years() order. */
  calendars: () => cached('all:calendars', async () => Promise.all((await api.years()).map(api.calendar))),
  /** Every year's PeriodAnalytics, in years() order. */
  periods: () => cached('all:periods', async () => Promise.all((await api.years()).map(api.year))),
  compositionAllTime: () => resource<CodeComposition>('/api/composition/all-time'),
  compositionYear: (year: number) => resource<CodeComposition>(`/api/composition/years/${year}`),
  compositionDay: (date: string) => resource<CommitLines[]>(`/api/composition/days/${date}`),
  compositionRepository: (id: number) => resource<RepositoryComposition>(`/api/composition/repositories/${id}`),
  /** Every year's CodeComposition, in years() order. */
  compositions: () => cached('all:compositions', async () => Promise.all((await api.years()).map(api.compositionYear)))
};

export type RepositoryName = { fullName: string; visibility: string };

/** id → name and visibility. Falls back to the single-repository endpoint for IDs missing from mostActive. */
export const repositoryNames = (ids: readonly number[]) => cached(`names:${ids.join(',')}`, () => lookupNames(ids));

async function lookupNames(ids: readonly number[]) {
  const { mostActive } = await api.repositories();
  const names = new Map<number, RepositoryName>(mostActive.map(repo => [repo.id, { fullName: repo.fullName, visibility: repo.visibility }]));
  await Promise.all(ids.filter(id => !names.has(id)).map(async id => {
    const repo = await api.repository(id).catch(() => null);
    if (repo) names.set(id, { fullName: repo.fullName, visibility: repo.visibility });
  }));
  return names;
}
