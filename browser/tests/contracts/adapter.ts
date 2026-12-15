// Loopfolio A04: test-only bridge from the local Analytics class (Node, SQLite) to plain fixture data.
// This file must never be imported from browser/src. The browser build would reject it.
import type { Analytics } from '../../../src/analytics/index.ts';
import { timeZone } from '../../../src/store.ts';
import type { CalendarCell, Context } from '../../src/contracts/index.ts';
import type { FixtureData } from '../../src/readers/fixture.ts';
import { datesOf, run } from '../fixtures/builders.ts';
import type { StoreSpec } from '../fixtures/builders.ts';

export const context = (year: number, overrides: Partial<Context> = {}): Context => ({
  session: 'session-1', accountKey: 'account-fictional-1', scopeKey: 'scope-1', generation: 'generation-1',
  run: 'run-1', year, zone: 'Africa/Lagos', cutoffUtc: '2026-01-15T12:00:00Z', ...overrides
});

/** Read everything a screen for one year needs, as plain data. Call inside `run`. */
export function datasetFrom(analytics: Analytics, ctx: Context, extraDays: readonly string[] = []): FixtureData {
  const { year } = ctx;
  if (analytics.year(year).coverage.cutoffUtc !== ctx.cutoffUtc) throw new Error('Context cutoff does not match the store cutoff.');
  const dates = datesOf(year);
  const daily = new Map(dates.map(date => [date, analytics.day(date)]));
  const coverage = analytics.year(year).coverage;
  const calendar: CalendarCell[] = dates.map(date => {
    const day = daily.get(date)!;
    return {
      contributionCalendarCount: day.contributionCalendarCount,
      period: { start: day.period.start, calendar: { state: day.period.calendar.state }, records: { state: day.period.records.state } },
      calendar: { status: day.calendar.status },
      activity: { totalRecords: day.activity.totalRecords }
    };
  });
  // Every date of the year, so a quiet but verified day reads as a zero-record day and not as unavailable.
  const day = Object.fromEntries([...dates.map(date => [date, daily.get(date)!] as const), ...extraDays.filter(date => !daily.has(date)).map(date => [date, analytics.day(date)] as const)]);
  return {
    context: ctx,
    snapshot: { runId: coverage.runId, runState: coverage.runState, cutoffUtc: coverage.cutoffUtc,
      discoveryVerified: coverage.discoveryVerified, timeZone: timeZone() },
    years: analytics.years(),
    year: { [year]: analytics.year(year) },
    month: Object.fromEntries(Array.from({ length: 12 }, (_, index) =>
      [`${year}-${String(index + 1).padStart(2, '0')}`, analytics.month(year, index + 1)])),
    day,
    calendar: { [year]: calendar }
  };
}

/** Build a synthetic store, read it through Analytics, and return plain data. The store is closed on return. */
export const buildDataset = (spec: StoreSpec, year: number, extraDays: readonly string[] = []) =>
  run(spec, analytics => structuredClone(datasetFrom(analytics, context(year, { zone: spec.zone }), extraDays)));
