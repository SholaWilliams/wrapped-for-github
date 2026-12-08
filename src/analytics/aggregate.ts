import { activityKinds, byText, dayMs, shiftDay } from './queries.ts';
import type { CalendarDay, LanguageSnapshot } from './queries.ts';
import type {
  ActivityCounts, ActivityKind, CalendarAnalytics, DateRange, InstantRange, LanguageComposition, RepositoryActivity
} from './types.ts';

export interface ObservedActivity {
  kind: ActivityKind;
  date: string | null;
  utc: string | null;
  repositoryIds: readonly number[];
}

export function countActivity(events: readonly ObservedActivity[]): ActivityCounts {
  const counts = { authoredCommits: 0, coauthoredCommits: 0, contributedCommits: 0,
    pullRequests: 0, reviews: 0, issues: 0, releases: 0, totalRecords: events.length };
  for (const event of events) counts[event.kind]++;
  counts.contributedCommits = counts.authoredCommits + counts.coauthoredCommits;
  return counts;
}

export function activityDelta(earlier: ActivityCounts, later: ActivityCounts): ActivityCounts {
  const metrics = [...activityKinds, 'contributedCommits', 'totalRecords'] as const;
  return Object.fromEntries(metrics.map(metric => [metric, later[metric] - earlier[metric]])) as ActivityCounts;
}

export function dateMatches(date: string | null, range: DateRange) {
  return date !== null && range.start <= date && date <= range.end;
}

export function countDays(range: DateRange) {
  return Math.max(0, (Date.parse(range.end) - Date.parse(range.start)) / dayMs + 1);
}

export function instantRange(events: readonly ObservedActivity[]): InstantRange | null {
  let firstUtc: string | null = null;
  let latestUtc: string | null = null;
  for (const { utc } of events) {
    if (!utc) continue;
    if (firstUtc === null || Date.parse(utc) < Date.parse(firstUtc)) firstUtc = utc;
    if (latestUtc === null || Date.parse(utc) > Date.parse(latestUtc)) latestUtc = utc;
  }
  return firstUtc && latestUtc ? { firstUtc, latestUtc } : null;
}

export function calendarAnalytics(days: CalendarDay[], range: DateRange): CalendarAnalytics {
  const expectedDays = countDays(range);
  const active = days.filter(day => day.count > 0);
  const months = new Map<string, number>();
  const weekdays = Array<number>(7).fill(0);
  let longestStreak: CalendarAnalytics['longestStreak'] = null;
  let streak: CalendarAnalytics['longestStreak'] = null;
  for (const { date, count } of active) {
    const month = date.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + count);
    weekdays[new Date(date).getUTCDay()] += count;
    streak = streak && date === shiftDay(streak.end, 1)
      ? { start: streak.start, end: date, days: streak.days + 1 }
      : { start: date, end: date, days: 1 };
    if (!longestStreak || streak.days > longestStreak.days) longestStreak = streak;
  }
  const month = [...months].sort((a, b) => b[1] - a[1] || byText(a[0], b[0]))[0];
  const weekdayMax = Math.max(...weekdays);
  const contributions = days.reduce((total, day) => total + day.count, 0);
  const bestDay = active.length ? active.reduce((best, day) => day.count > best.count ? day : best) : null;
  const partialDays = days.filter(day => day.partial).length;
  const observedYears = new Map(days.map(day => [Number(day.date.slice(0, 4)), day.cutoffUtc]));
  return {
    status: !days.length ? 'unavailable' : days.length === expectedDays && !partialDays ? 'verified' : 'partial',
    expectedDays,
    verifiedDays: days.length,
    partialDays,
    observedThroughDate: days[days.length - 1]?.date ?? null,
    observations: [...observedYears].map(([year, cutoffUtc]) => ({ year, cutoffUtc })),
    contributions: days.length ? contributions : null,
    activeDays: days.length ? active.length : null,
    activeMonths: days.length ? months.size : null,
    mostActiveMonth: month ? { month: month[0], count: month[1] } : null,
    mostActiveWeekday: weekdayMax ? { weekday: weekdays.indexOf(weekdayMax), count: weekdayMax } : null,
    mostActiveDay: bestDay ? { date: bestDay.date, count: bestDay.count } : null,
    weekdayContributions: days.length ? weekdays : null,
    longestStreak,
    averagePerActiveDay: active.length ? contributions / active.length : null,
    activityRange: active.length ? { start: active[0].date, end: active[active.length - 1].date } : null
  };
}

export function eventsByRepository(events: readonly ObservedActivity[]) {
  const groups = new Map<number, ObservedActivity[]>();
  for (const event of events) {
    for (const id of event.repositoryIds) {
      const group = groups.get(id) ?? [];
      group.push(event);
      groups.set(id, group);
    }
  }
  return groups;
}

export function repositoryDistribution(groups: Map<number, ObservedActivity[]>): RepositoryActivity[] {
  const entries = [...groups].map(([repositoryId, events]) => ({ repositoryId, counts: countActivity(events) }));
  const memberships = entries.reduce((total, entry) => total + entry.counts.totalRecords, 0);
  const commits = entries.reduce((total, entry) => total + entry.counts.contributedCommits, 0);
  return entries.map(entry => ({
    ...entry,
    recordShare: entry.counts.totalRecords / memberships,
    commitShare: commits ? entry.counts.contributedCommits / commits : null
  })).sort((a, b) => b.counts.totalRecords - a.counts.totalRecords || a.repositoryId - b.repositoryId);
}

export function languageComposition(repositoryIds: readonly number[], snapshots: Map<number, LanguageSnapshot>): LanguageComposition {
  const available = repositoryIds.map(id => snapshots.get(id)).filter(snapshot => snapshot !== undefined);
  const totals = new Map<string, number>();
  for (const snapshot of available) {
    for (const { language, bytes } of snapshot.languages) totals.set(language, (totals.get(language) ?? 0) + bytes);
  }
  const timestamps = available.map(snapshot => snapshot.observedUtc).sort((a, b) => Date.parse(a) - Date.parse(b));
  const totalBytes = [...totals.values()].reduce((total, bytes) => total + bytes, 0);
  return {
    basis: 'latest_verified_repository_snapshots',
    historicalSnapshots: 'unavailable',
    status: !available.length ? 'unavailable' : available.length === repositoryIds.length ? 'verified' : 'partial',
    repositories: repositoryIds.length,
    repositoriesWithSnapshot: available.length,
    observedUtcRange: timestamps.length ? { start: timestamps[0], end: timestamps[timestamps.length - 1] } : null,
    totalBytes: available.length ? totalBytes : null,
    languages: [...totals].map(([language, bytes]) => ({ language, bytes, share: totalBytes ? bytes / totalBytes : null }))
      .sort((a, b) => b.bytes - a.bytes || byText(a.language, b.language))
  };
}
