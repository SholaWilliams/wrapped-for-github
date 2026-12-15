// Loopfolio A03: freeze F02-F05 against the local analytics engine.
// Run: node --test browser/tests/oracle/analytics.oracle.test.ts
// Reproduce the deliberate fault: LOOPFOLIO_DATE_SHIFT=1 (every input date moves by one day; the run must exit 1).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Analytics } from '../../../src/analytics/index.ts';
import { datesOf, run } from '../fixtures/builders.ts';
import { cases } from '../fixtures/cases.ts';

type Peak = { month?: string; date?: string; weekday?: number; count: number } | null;
interface YearExpectation {
  year: number; cells: number; nonZero: Record<string, number>; total: number; activeDays: number; activeMonths: number;
  averagePerActiveDay: [number, number] | null; streak: { start: string; end: string; days: number } | null;
  monthTotals: number[]; weekdayTotals: number[];
  peakMonths: { value: number; months: string[] } | null;
  peakDay: { date: string; count: number } | null; peakWeekday: { weekday: number; count: number } | null;
}
const oracle = JSON.parse(readFileSync(new URL('./expected.json', import.meta.url), 'utf8')) as {
  cases: Record<string, any>; divergences: Record<string, { engine: Record<string, any> }>;
};
const injected = Number(process.env.LOOPFOLIO_DATE_SHIFT ?? 0);
if (!Number.isInteger(injected)) throw new RangeError('LOOPFOLIO_DATE_SHIFT must be a whole number of days.');

function observeYear(analytics: Analytics, year: number) {
  const { calendar } = analytics.year(year);
  return {
    status: calendar.status, expectedDays: calendar.expectedDays, verifiedDays: calendar.verifiedDays,
    cells: datesOf(year).map(date => [date, analytics.day(date).contributionCalendarCount] as const),
    total: calendar.contributions, activeDays: calendar.activeDays, activeMonths: calendar.activeMonths,
    average: calendar.averagePerActiveDay, streak: calendar.longestStreak,
    monthTotals: Array.from({ length: 12 }, (_, index) => analytics.month(year, index + 1).calendar.contributions),
    weekdayTotals: calendar.weekdayContributions,
    mostActiveMonth: calendar.mostActiveMonth, mostActiveDay: calendar.mostActiveDay, mostActiveWeekday: calendar.mostActiveWeekday
  };
}
type YearObservation = ReturnType<typeof observeYear>;

function observeDay(analytics: Analytics, date: string) {
  const day = analytics.day(date);
  return { records: day.activity.totalRecords, native: day.contributionCalendarCount,
    commitInstants: day.commits.map(commit => commit.authoredUtc) };
}

/** Compare one complete year with its hand-calculated row. Returns one line per mismatch. */
function diffYear(label: string, want: YearExpectation, got: YearObservation, frozen: Record<string, Peak> = {}): string[] {
  const out: string[] = [];
  const same = (name: string, expected: unknown, actual: unknown) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      out.push(`${label} ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  };
  same('status', 'verified', got.status);
  same('expected days', want.cells, got.expectedDays);
  same('verified days', want.cells, got.verifiedDays);
  for (const [date, count] of got.cells) same(`row ${date}`, want.nonZero[date] ?? 0, count);
  same('total', want.total, got.total);
  same('active days', want.activeDays, got.activeDays);
  same('active months', want.activeMonths, got.activeMonths);
  same('streak', want.streak, got.streak);
  same('month totals', want.monthTotals, got.monthTotals);
  same('weekday totals', want.weekdayTotals, got.weekdayTotals);
  if (want.averagePerActiveDay === null) { if (got.average !== null) out.push(`${label} average: expected null, got ${got.average}`); }
  else {
    const [numerator, denominator] = want.averagePerActiveDay;
    if (got.average === null || !Number.isFinite(got.average) || Math.abs(got.average * denominator - numerator) > 1e-9) {
      same('average', numerator / denominator, got.average);
    }
  }
  // The tie set a headline layer can read from the engine's own month rows must equal the hand-calculated tie set.
  const high = Math.max(...got.monthTotals.map(total => total ?? 0));
  const tied = high > 0 ? got.monthTotals.flatMap((total, index) => total === high ? [`${want.year}-${String(index + 1).padStart(2, '0')}`] : []) : [];
  same('tied months from engine rows', want.peakMonths?.months ?? [], tied);
  same('peak value from engine rows', want.peakMonths?.value ?? 0, high);
  // The engine's own peak fields. A frozen divergence replaces the oracle value and is logged in expected.json.
  const tie = (want.peakMonths?.months.length ?? 0) > 1;
  if (tie && !('mostActiveMonth' in frozen)) out.push(`${label}: tied peak has no frozen divergence`);
  same('peak month', 'mostActiveMonth' in frozen ? frozen.mostActiveMonth
    : want.peakMonths && { month: want.peakMonths.months[0], count: want.peakMonths.value }, got.mostActiveMonth);
  same('peak day', 'mostActiveDay' in frozen ? frozen.mostActiveDay : want.peakDay, got.mostActiveDay);
  same('peak weekday', 'mostActiveWeekday' in frozen ? frozen.mostActiveWeekday : want.peakWeekday, got.mostActiveWeekday);
  return out;
}

const f02 = oracle.cases.F02 as YearExpectation;

test('the harness reads an in-memory store only', () => {
  const file = run(cases.f02(), (_, db) => (db.prepare('PRAGMA database_list').all() as { file: string }[])[0].file);
  assert.equal(file, '');
});

test('F02: complete 2025 year, three active days, Jan and Feb tied at 5', () => {
  const got = run(cases.f02(injected), analytics => observeYear(analytics, 2025));
  assert.deepEqual(diffYear('F02', f02, got, { mostActiveMonth: oracle.divergences.D1.engine.mostActiveMonth }), []);
});

test('F03: leap year 2024 has 366 rows, total 11 and a unique February peak at 6', () => {
  const got = run(cases.f03(injected), analytics => observeYear(analytics, 2024));
  assert.deepEqual(diffYear('F03', oracle.cases.F03, got), []);
});

test('F03: a full empty year has 366 verified zero rows and no peak', () => {
  const got = run(cases.f03Empty(injected), analytics => observeYear(analytics, 2024));
  assert.deepEqual(diffYear('F03-empty', oracle.cases['F03-empty'], got), []);
});

test('F03: a year with one positive date matches, and the engine headline fields are frozen as divergence D3', () => {
  const got = run(cases.f03Single(injected), analytics => observeYear(analytics, 2024));
  const { engine } = oracle.divergences.D3;
  assert.deepEqual(diffYear('F03-single', oracle.cases['F03-single'], got, engine), []);
});

test('F04: with Jan 2 removed, Jan 2 is unknown and no verified total, streak or peak appears; D2 is frozen', () => {
  const want = oracle.cases['F04-missing-date'];
  const { got, stored, receiptRecords, exposedTotals } = run(cases.f04MissingDate(injected), (analytics, db) => ({
    got: observeYear(analytics, 2025),
    receiptRecords: (db.prepare("SELECT records FROM pagination_checkpoints WHERE kind='calendar' AND scope='2025'").get() as { records: number }).records,
    stored: db.prepare('SELECT github_date AS date, count FROM calendar_entries ORDER BY github_date').all() as { date: string; count: number }[],
    exposedTotals: [analytics.year(2025).calendar.contributions, analytics.allTime().calendar.contributions]
  }));
  const out: string[] = [];
  const same = (name: string, expected: unknown, actual: unknown) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) out.push(`F04 ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  };
  // Stored input: 364 rows, the observed sum, the known rows, and no Jan 2.
  const knownDates = datesOf(want.year).filter(date => !want.unknownDates.includes(date));
  same('stored dates', knownDates, stored.map(row => row.date));
  same('receipt records', knownDates.length, receiptRecords);
  same('expected days', want.cells, got.expectedDays);
  same('lower bound flag', want.observedSumIsLowerBound, got.status !== 'verified');
  same('observed sum', want.observedSum, stored.reduce((sum, row) => sum + row.count, 0));
  for (const date of want.unknownDates) same(`stored ${date}`, undefined, stored.find(row => row.date === date));
  for (const [date, count] of Object.entries(want.knownRows)) same(`stored ${date}`, count, stored.find(row => row.date === date)?.count);
  // Engine claims that must hold now: the unknown date stays unknown, and nothing is called verified.
  for (const date of want.unknownDates) same(`engine ${date}`, null, got.cells.find(([cell]) => cell === date)?.[1]);
  same('verified annual total', want.verifiedAnnualTotal, got.total);
  same('month totals', Array(12).fill(null), got.monthTotals);
  same('weekday totals', null, got.weekdayTotals);
  same('active days', null, got.activeDays);
  same('active months', null, got.activeMonths);
  same('average', null, got.average);
  same('streak', want.streak, got.streak);
  same('peak month', want.peakMonths, got.mostActiveMonth);
  same('peak day', null, got.mostActiveDay);
  same('peak weekday', null, got.mostActiveWeekday);
  // Divergence D2, frozen: the engine withholds every row and does not expose the observed sum.
  const frozen = oracle.divergences.D2.engine;
  same('D2 status', frozen.calendarStatus, got.status);
  same('D2 known cells', frozen.knownCells, got.cells.filter(([, count]) => count !== null).length);
  same('D2 year contributions', frozen.yearContributions, got.total);
  same('D2 observed sum exposed', frozen.observedSumExposed, exposedTotals.some(total => total !== null));
  assert.deepEqual(out, []);
});

test('F04: one blocked organization of three leaves 2 of 3 checked and keeps the native calendar (one repository per organization)', () => {
  const want = oracle.cases['F04-blocked-organization'];
  const { got, coverage, commits, scoped, owners } = run(cases.f04BlockedOrganization(injected), (analytics, db) => {
    const year = analytics.year(2025);
    return { got: observeYear(analytics, 2025), coverage: year.coverage.activity.authoredCommits,
      commits: year.activity.authoredCommits, scoped: year.coverage.repositoriesInLatestRun,
      owners: db.prepare('SELECT count(*) AS repositories, count(DISTINCT c.id) AS organizations FROM repositories r JOIN contributors c ON c.id = r.owner_id AND c.kind = \'Organization\'').get() as { repositories: number; organizations: number } };
  });
  assert.deepEqual(diffYear('F04-org calendar', f02, got, { mostActiveMonth: oracle.divergences.D1.engine.mostActiveMonth }), []);
  assert.equal(got.total, want.nativeCalendarTotal);
  assert.deepEqual({ ...owners }, { repositories: want.organizations.known, organizations: want.organizations.known }, 'one repository per organization');
  assert.equal(scoped, want.organizations.known);
  assert.equal(coverage.verifiedRepositories, want.organizations.checked);
  assert.equal(coverage.scopedRepositories - coverage.verifiedRepositories, want.organizations.blocked);
  assert.equal(want.authoredCommitsIsLowerBound, coverage.status !== 'verified');
  assert.equal(coverage.status, 'partial', 'two of three is never verified');
  assert.equal(commits, want.authoredCommitsObserved);
});

function f05Diff(zone: 'lagos' | 'utc', shift: number) {
  const name = zone === 'utc' ? 'UTC' : 'Africa/Lagos';
  const want = oracle.cases.F05;
  const seen = run(cases.f05(name, shift), analytics => ({
    days: Object.fromEntries(['2024-12-31', '2025-01-01'].map(date => [date, observeDay(analytics, date)])),
    year: observeYear(analytics, want.nativeYear)
  }));
  const out: string[] = [];
  if (seen.year.cells.length !== datesOf(want.nativeYear).length) out.push(`F05 ${name} native cells: expected ${datesOf(want.nativeYear).length}, got ${seen.year.cells.length}`);
  for (const [date, row] of Object.entries(want[zone] as Record<string, { records: number; native: number | null }>)) {
    const day = seen.days[date];
    if (day.records !== row.records) out.push(`F05 ${name} ${date} records: expected ${row.records}, got ${day.records}`);
    if (day.native !== row.native) out.push(`F05 ${name} ${date} native: expected ${row.native}, got ${day.native}`);
    if (day.records && JSON.stringify(day.commitInstants) !== JSON.stringify([want.instantUtc])) {
      out.push(`F05 ${name} ${date} instant: expected ${want.instantUtc}, got ${JSON.stringify(day.commitInstants)}`);
    }
  }
  if (seen.year.total !== want.nativeYearTotal) out.push(`F05 ${name} native total: expected ${want.nativeYearTotal}, got ${seen.year.total}`);
  for (const [date, count] of seen.year.cells) if (count !== 0) out.push(`F05 ${name} native ${date}: expected 0, got ${count}`);
  return { out, cells: seen.year.cells };
}

test('F05: 2024-12-31T23:30:00Z is a 2025-01-01 record in Africa/Lagos and a 2024-12-31 record in UTC; native cells stay equal', () => {
  const lagos = f05Diff('lagos', injected);
  const utc = f05Diff('utc', injected);
  assert.deepEqual(lagos.out, []);
  assert.deepEqual(utc.out, []);
  assert.deepEqual(lagos.cells, utc.cells, 'the zone must not move any native cell');
});

test('a deliberate one-day date shift is detected in F02, F03 and F05', () => {
  const f02Shifted = run(cases.f02(1), analytics => observeYear(analytics, 2025));
  const f03Shifted = run(cases.f03(1), analytics => observeYear(analytics, 2024));
  const shiftedRows = (lines: string[]) => lines.filter(line => / row /.test(line)).length;
  assert.ok(shiftedRows(diffYear('F02', f02, f02Shifted)) === 5, 'F02 shift changes rows on Jan 1, Jan 2, Jan 3, Feb 1 and Feb 2');
  assert.equal(shiftedRows(diffYear('F03', oracle.cases.F03, f03Shifted)), 7, 'F03 shift changes Jan 1-3, Feb 1-2, Feb 29 and Mar 1');
  assert.ok(f05Diff('lagos', 1).out.some(line => line.includes('2025-01-01 records')), 'F05 shift moves the record date');
});
