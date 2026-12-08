import { DatabaseSync } from 'node:sqlite';
import { databaseFile, lagosDate, LEGACY_TIME_ZONE, setTimeZone } from '../store.ts';
import {
  activityDelta, calendarAnalytics, countActivity, countDays, dateMatches, eventsByRepository,
  instantRange, languageComposition, repositoryDistribution
} from './aggregate.ts';
import type { ObservedActivity } from './aggregate.ts';
import { buildContext, commitLines, composition, readComposition, repositoryComposition } from './composition.ts';
import type { CompositionContext, ScopeCommit } from './composition.ts';
import { byText, coverageFor, readHistorySnapshot, shiftDay } from './queries.ts';
import type { HistorySnapshot } from './queries.ts';
import type {
  AllTimeAnalytics, AnalyticsPeriod, CodeComposition, CommitLines, CommitRecord, DailyAnalytics, DateRange, LanguageComposition,
  ObservationWindow, PeriodAnalytics, RepositoryAnalytics, RepositoryComposition, RepositoryMetadata, YearComparison
} from './types.ts';

export type * from './types.ts';

function yearRange(year: number): DateRange {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new RangeError('Invalid year.');
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

function monthRange(year: number, month: number): DateRange {
  const range = yearRange(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError('Invalid month.');
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  return { start, end: month === 12 ? range.end : shiftDay(`${year}-${String(month + 1).padStart(2, '0')}-01`, -1) };
}

function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && shiftDay(date, 0) === date;
}

function observationWindow(range: DateRange, first: string, cutoff: string): ObservationWindow {
  if (range.start > cutoff || range.end < first) return { throughDate: null, state: 'unobserved' };
  return {
    throughDate: range.end < cutoff ? range.end : cutoff,
    state: range.end < cutoff && range.start >= first ? 'complete' : 'partial'
  };
}

function languageChanges(earlier: LanguageComposition, later: LanguageComposition) {
  if (earlier.status !== 'verified' || later.status !== 'verified' || !earlier.totalBytes || !later.totalBytes) return null;
  const before = new Map(earlier.languages.map(language => [language.language, language.share ?? 0]));
  const after = new Map(later.languages.map(language => [language.language, language.share ?? 0]));
  return [...new Set([...before.keys(), ...after.keys()])].sort(byText).map(language => {
    const earlierShare = before.get(language) ?? 0;
    const laterShare = after.get(language) ?? 0;
    return { language, earlierShare, laterShare, shareChange: laterShare - earlierShare };
  });
}

function comparisonChanges(earlier: PeriodAnalytics, later: PeriodAnalytics): YearComparison['changes'] {
  const before = new Map(earlier.repositories.map(repo => [repo.repositoryId, repo]));
  const after = new Map(later.repositories.map(repo => [repo.repositoryId, repo]));
  const repositories = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b).map(repositoryId => {
    const earlierRecords = before.get(repositoryId)?.counts.totalRecords ?? 0;
    const laterRecords = after.get(repositoryId)?.counts.totalRecords ?? 0;
    const trend: NonNullable<YearComparison['changes']>['repositories'][number]['trend'] =
      earlierRecords === 0 ? 'emerging' : laterRecords < earlierRecords ? 'declining' :
      laterRecords > earlierRecords ? 'increasing' : 'unchanged';
    return {
      repositoryId, earlierRecords, laterRecords, trend,
      recordShareChange: (after.get(repositoryId)?.recordShare ?? 0) - (before.get(repositoryId)?.recordShare ?? 0)
    };
  });
  const a = earlier.calendar;
  const b = later.calendar;
  const calendar = a.status === 'verified' && b.status === 'verified' ? {
    contributions: b.contributions! - a.contributions!,
    activeDays: b.activeDays! - a.activeDays!,
    activeMonths: b.activeMonths! - a.activeMonths!,
    averagePerActiveDay: a.averagePerActiveDay === null || b.averagePerActiveDay === null
      ? null : b.averagePerActiveDay - a.averagePerActiveDay,
    weekdayContributions: b.weekdayContributions!.map((count, weekday) => count - a.weekdayContributions![weekday]),
    longestStreakDays: (b.longestStreak?.days ?? 0) - (a.longestStreak?.days ?? 0)
  } : null;
  return { activity: activityDelta(earlier.activity, later.activity), calendar, repositories,
    languageComposition: languageChanges(earlier.languages, later.languages) };
}

export class Analytics {
  private readonly history: HistorySnapshot;
  private readonly authored: CommitRecord[];
  private readonly committed: CommitRecord[];
  private readonly events: ObservedActivity[];
  private readonly repoEvents: Map<number, ObservedActivity[]>;
  private readonly calendarCutoff: string;
  private readonly recordCutoff: string;
  private readonly recordStart: string;
  private readonly composed: CompositionContext;

  constructor(db: DatabaseSync, accountId?: number) {
    this.history = readHistorySnapshot(db, accountId);
    this.composed = buildContext(readComposition(db));
    const cutoff = Date.parse(this.history.run.cutoff_utc);
    this.authored = this.history.commits.filter(commit =>
      (commit.isPrimaryAuthor || commit.isCoAuthor) && (commit.authoredUtc === null || Date.parse(commit.authoredUtc) <= cutoff))
      .map(commit => ({ ...commit, repositoryIds: this.history.authorRepositories.get(commit.id)! }));
    this.committed = this.history.commits.filter(commit =>
      commit.isCommitter && (commit.committedUtc === null || Date.parse(commit.committedUtc) <= cutoff));
    this.events = [
      ...this.authored.map<ObservedActivity>(commit => ({
        kind: commit.isPrimaryAuthor ? 'authoredCommits' : 'coauthoredCommits',
        utc: commit.authoredUtc, date: commit.authoredDate, repositoryIds: commit.repositoryIds
      })),
      ...this.history.objects.map<ObservedActivity>(event => ({
        kind: event.kind, utc: event.occurredUtc, date: event.date, repositoryIds: event.repositoryIds
      }))
    ];
    this.repoEvents = eventsByRepository(this.events);
    this.calendarCutoff = this.history.run.cutoff_utc.slice(0, 10);
    this.recordCutoff = lagosDate(this.history.run.cutoff_utc)!;
    this.recordStart = [...this.events.map(event => event.date), ...this.committed.map(commit => commit.committedDate)]
      .reduce<string>((first, date) => date && date < first ? date : first, this.history.calendarStart);
  }

  private period(range: DateRange): AnalyticsPeriod {
    return { ...range,
      calendar: observationWindow(range, this.history.calendarStart, this.calendarCutoff),
      records: observationWindow(range, this.recordStart, this.recordCutoff)
    };
  }

  private summarize(range: DateRange, includeUndated = false): PeriodAnalytics {
    const events = this.events.filter(event => dateMatches(event.date, range) || includeUndated && event.date === null);
    const repositories = repositoryDistribution(eventsByRepository(events));
    return {
      period: this.period(range),
      coverage: structuredClone(this.history.coverage),
      calendar: calendarAnalytics(this.history.calendar.filter(day => dateMatches(day.date, range)), range),
      activity: countActivity(events),
      committedCommits: this.committed.filter(commit => dateMatches(commit.committedDate, range) ||
        includeUndated && commit.committedDate === null).length,
      repositoryCount: repositories.length,
      repositories,
      languages: languageComposition(repositories.map(repo => repo.repositoryId), this.history.languages),
      activityRange: instantRange(events)
    };
  }

  allTime(): AllTimeAnalytics {
    const range = { start: this.recordStart, end: this.recordCutoff };
    return {
      ...this.summarize(range, true),
      calendar: calendarAnalytics(this.history.calendar, { start: this.history.calendarStart, end: this.calendarCutoff }),
      undatedAuthoredCommits: this.authored.filter(commit => commit.isPrimaryAuthor && commit.authoredDate === null).length,
      undatedCoauthoredCommits: this.authored.filter(commit => !commit.isPrimaryAuthor && commit.authoredDate === null).length,
      undatedCommittedCommits: this.committed.filter(commit => commit.committedDate === null).length,
      commitsByYear: this.years().map(year => {
        const window = yearRange(year);
        const counts = countActivity(this.events.filter(event => dateMatches(event.date, window)));
        return { year, period: this.period(window),
          authoredCommits: counts.authoredCommits, coauthoredCommits: counts.coauthoredCommits,
          contributedCommits: counts.contributedCommits,
          committedCommits: this.committed.filter(commit => dateMatches(commit.committedDate, window)).length };
      })
    };
  }

  years(): number[] {
    const first = Number(this.recordStart.slice(0, 4));
    const last = Number(this.recordCutoff.slice(0, 4));
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  }

  year(year: number): PeriodAnalytics {
    return this.summarize(yearRange(year));
  }

  month(year: number, month: number): PeriodAnalytics {
    return this.summarize(monthRange(year, month));
  }

  day(date: string): DailyAnalytics {
    if (!validDate(date)) throw new RangeError('Invalid date. Use YYYY-MM-DD.');
    const result = this.summarize({ start: date, end: date });
    const objects = this.history.objects.filter(event => event.date === date);
    const sortedCommits = (records: CommitRecord[], field: 'authoredUtc' | 'committedUtc') =>
      records.sort((a, b) => Date.parse(a[field]!) - Date.parse(b[field]!) || byText(a.id, b.id));
    const commits = sortedCommits(this.authored.filter(commit => commit.authoredDate === date), 'authoredUtc');
    const commitsAsCommitter = sortedCommits(this.committed.filter(commit => commit.committedDate === date), 'committedUtc');
    const involvedRepositoryIds = [...new Set([...commits, ...commitsAsCommitter, ...objects]
      .flatMap(record => record.repositoryIds))].sort((a, b) => a - b);
    return {
      ...result,
      contributionCalendarCount: result.calendar.contributions,
      involvedRepositoryIds,
      commits: structuredClone(commits),
      commitsAsCommitter: structuredClone(commitsAsCommitter),
      pullRequests: structuredClone(objects.filter(event => event.kind === 'pullRequests')),
      reviews: structuredClone(objects.filter(event => event.kind === 'reviews')),
      issues: structuredClone(objects.filter(event => event.kind === 'issues')),
      releases: structuredClone(objects.filter(event => event.kind === 'releases'))
    };
  }

  private summarizeRepository(repository: RepositoryMetadata): RepositoryAnalytics {
    const events = this.repoEvents.get(repository.id) ?? [];
    const activityRange = instantRange(events);
    return {
      ...repository,
      counts: countActivity(events),
      coverage: { ...this.history.coverage,
        activity: coverageFor(new Map([[repository.id, this.history.repositoryCoverage.get(repository.id)!]]),
          repository.inLatestRun, this.history.observedCoauthors.has(repository.id))
      },
      languages: languageComposition([repository.id], this.history.languages),
      activityRange,
      observedSpanDays: activityRange ? countDays({
        start: lagosDate(activityRange.firstUtc)!, end: lagosDate(activityRange.latestUtc)!
      }) : null,
      activityByYear: this.years().map(year => {
        const range = yearRange(year);
        return { year, period: this.period(range), counts: countActivity(events.filter(event => dateMatches(event.date, range))) };
      })
    };
  }

  repository(repositoryId: number): RepositoryAnalytics | null {
    const repository = this.history.repositories.find(repo => repo.id === repositoryId);
    return repository ? this.summarizeRepository(repository) : null;
  }

  repositories() {
    const active = this.history.repositories.filter(repo => this.repoEvents.has(repo.id))
      .map(repo => this.summarizeRepository(repo));
    const mostActive = active.sort((a, b) => b.counts.totalRecords - a.counts.totalRecords || a.id - b.id);
    const longestHistory = mostActive.filter(repo => repo.observedSpanDays !== null)
      .sort((a, b) => b.observedSpanDays! - a.observedSpanDays! || b.counts.totalRecords - a.counts.totalRecords || a.id - b.id);
    return { mostActive, longestHistory };
  }

  private scoped(primary: boolean, include: (date: string) => boolean = () => true): ScopeCommit[] {
    return this.authored.filter(commit => commit.authoredDate !== null && include(commit.authoredDate) &&
      (primary ? commit.isPrimaryAuthor : commit.isCoAuthor && !commit.isPrimaryAuthor))
      .map(commit => ({ sha: commit.id, repositoryIds: commit.repositoryIds, date: commit.authoredDate }));
  }

  private composeRange(range: DateRange | null): CodeComposition {
    const include = (date: string) => !range || dateMatches(date, range);
    return composition(this.composed, this.scoped(true, include), this.scoped(false, include), range);
  }

  compositionAllTime(): CodeComposition {
    return this.composeRange(null);
  }

  compositionYear(year: number): CodeComposition {
    return this.composeRange(yearRange(year));
  }

  compositionMonth(year: number, month: number): CodeComposition {
    return this.composeRange(monthRange(year, month));
  }

  commitLines(date: string): CommitLines[] {
    if (!validDate(date)) throw new RangeError('Invalid date. Use YYYY-MM-DD.');
    const commits = this.authored.filter(commit => commit.authoredDate === date)
      .sort((a, b) => Date.parse(a.authoredUtc!) - Date.parse(b.authoredUtc!) || byText(a.id, b.id));
    return commitLines(this.composed, commits.map(commit => commit.id));
  }

  repositoryComposition(repositoryId: number): RepositoryComposition | null {
    if (!this.history.repositories.some(repo => repo.id === repositoryId)) return null;
    return repositoryComposition(this.composed, repositoryId, this.scoped(true), this.scoped(false));
  }

  compareYears(earlierYear: number, laterYear: number): YearComparison {
    const earlier = yearRange(earlierYear);
    const later = yearRange(laterYear);
    if (earlierYear >= laterYear) throw new RangeError('Supply years in chronological order.');
    const completeThrough = shiftDay(this.calendarCutoff < this.recordCutoff ? this.calendarCutoff : this.recordCutoff, -1);
    if (later.start > completeThrough || earlier.start < this.history.calendarStart) {
      return { earlierYear, laterYear, basis: 'unavailable', earlier: null, later: null, changes: null };
    }
    const basis = later.end <= completeThrough ? 'full_years' : 'matched_through_month_day';
    if (basis === 'matched_through_month_day') {
      let monthDay = completeThrough.slice(5);
      if (!validDate(`${earlierYear}-${monthDay}`)) monthDay = '02-28';
      earlier.end = `${earlierYear}-${monthDay}`;
      later.end = `${laterYear}-${monthDay}`;
    }
    const before = this.summarize(earlier);
    const after = this.summarize(later);
    return { earlierYear, laterYear, basis, earlier: before, later: after, changes: comparisonChanges(before, after) };
  }
}

export function openAnalytics(location: string | URL = databaseFile, accountId?: number): Analytics {
  const db = new DatabaseSync(location, { readOnly: true, timeout: 5000 });
  try {
    let stored: string | undefined;
    try { stored = (db.prepare("SELECT value FROM settings WHERE key='time_zone'").get() as { value: string } | undefined)?.value; }
    catch { stored = undefined; } // settings table missing: the archive predates migration 005
    setTimeZone(stored ?? LEGACY_TIME_ZONE);
    return new Analytics(db, accountId);
  } finally {
    db.close();
  }
}
