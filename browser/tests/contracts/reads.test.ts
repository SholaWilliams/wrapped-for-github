// Loopfolio A04: the read contract, the fixture source and the guard.
// Run: node --test browser/tests/contracts/reads.test.ts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { days as demoDays } from '../../../demo/year.ts';
import { ReadError } from '../../src/contracts/index.ts';
import type { Context, Reply, Request, Source } from '../../src/contracts/index.ts';
import { createFixtureSource } from '../../src/readers/fixture.ts';
import type { FixtureData } from '../../src/readers/fixture.ts';
import { createReader } from '../../src/readers/guard.ts';
import { cases } from '../fixtures/cases.ts';
import { datesOf } from '../fixtures/builders.ts';
import type { StoreSpec } from '../fixtures/builders.ts';
import { buildDataset, context } from './adapter.ts';

const oracle = JSON.parse(readFileSync(new URL('../oracle/expected.json', import.meta.url), 'utf8')).cases;
const reference = JSON.parse(readFileSync(new URL('../reference/year-2025.json', import.meta.url), 'utf8'));
// Account created in 2024 and cutoff in January 2026: the engine lists three years. Worked out from the spec, not read from the engine.
const YEARS = [2024, 2025, 2026];
const FIRST_OF_YEAR = (year: number) => `${year}-01-01`;

const tick = () => new Promise<void>(resolve => setTimeout(resolve));
const problemOf = async (promise: Promise<unknown>) => {
  try { await promise; } catch (error) { if (error instanceof ReadError) return error.problem.code; throw error; }
  return 'resolved';
};
function counting(source: Source) {
  const seen = { calls: 0, signals: [] as AbortSignal[], accounts: [] as string[] };
  const wrapped: Source = (request, signal) => { seen.calls++; seen.signals.push(signal); seen.accounts.push(request.context.accountKey); return source(request, signal); };
  return { source: wrapped, seen };
}
const monthTotals = async (reader: ReturnType<typeof createReader>, year: number) =>
  Promise.all(Array.from({ length: 12 }, async (_, index) =>
    (await reader.read('month', { year, month: index + 1 })).calendar.contributions));

// ---- F01 to F05: the fixture reader serves the same values as the oracle and as the local engine ----------------

const f01: StoreSpec = {
  zone: 'Africa/Lagos', createdUtc: '2024-01-01T00:00:00Z', cutoffUtc: '2026-01-15T12:00:00Z',
  calendars: [{ year: 2025, counts: Object.fromEntries(demoDays.filter(day => day.contributions > 0)
    .map(day => [day.date.toISOString().slice(0, 10), day.contributions])) }]
};

test('F01: the sample year reads as 365 dates, 1,455 contributions, 214 active and the frozen monthly sums', async () => {
  const data = buildDataset(f01, 2025, ['2025-11-12', '2025-11-13']);
  const reader = createReader(createFixtureSource(data), data.context);
  const year = await reader.read('year', { year: 2025 });
  assert.equal(year.calendar.verifiedDays, reference.days);
  assert.equal(year.calendar.contributions, reference.contributions);
  assert.equal(year.calendar.activeDays, reference.activeDays);
  assert.deepEqual(await monthTotals(reader, 2025), reference.months);
  const november12 = await reader.read('day', { date: '2025-11-12' });
  const november13 = await reader.read('day', { date: '2025-11-13' });
  assert.equal(november12.contributionCalendarCount, reference.november12.contributions);
  assert.equal(november13.contributionCalendarCount, 0);
  assert.equal(november13.calendar.status, 'verified', '13 November is a verified zero, not unknown');
});

const rowCases: { name: string; spec: StoreSpec; year: number; want: any }[] = [
  { name: 'F02', spec: cases.f02(), year: 2025, want: oracle.F02 },
  { name: 'F03', spec: cases.f03(), year: 2024, want: oracle.F03 },
  { name: 'F03 empty', spec: cases.f03Empty(), year: 2024, want: oracle['F03-empty'] },
  { name: 'F03 single date', spec: cases.f03Single(), year: 2024, want: oracle['F03-single'] }
];
for (const { name, spec, year, want } of rowCases) {
  test(`${name}: every calendar row, the year and the monthly sums read back as the A03 oracle says`, async () => {
    const data = buildDataset(spec, year);
    const reader = createReader(createFixtureSource(data), data.context);
    const cells = await reader.read('calendar', { year });
    assert.equal(cells.length, want.cells);
    for (let index = 0; index < want.cells; index++) {
      const cell = cells[index];
      assert.ok(cell, `row ${index} exists`);
      const date = cell.period.start;
      assert.equal(date, datesOf(year)[index], `row ${index} is in calendar order`);
      assert.equal(cell.contributionCalendarCount, want.nonZero[date] ?? 0, `row ${date} (index ${index})`);
    }
    const period = await reader.read('year', { year });
    assert.equal(period.calendar.contributions, want.total);
    assert.equal(period.calendar.activeDays, want.activeDays);
    assert.deepEqual(await monthTotals(reader, year), want.monthTotals);
  });
}

test('F04: with Jan 2 removed the reader returns unknown rows and no verified total (accepted divergence D2)', async () => {
  const want = oracle['F04-missing-date'];
  const data = buildDataset(cases.f04MissingDate(), 2025);
  const reader = createReader(createFixtureSource(data), data.context);
  const cells = await reader.read('calendar', { year: 2025 });
  assert.equal(cells.length, want.cells);
  assert.equal(cells.find(cell => cell.period.start === want.unknownDates[0])?.contributionCalendarCount, null);
  assert.ok(cells.every(cell => cell.contributionCalendarCount === null), 'D2: the engine withholds every row');
  const year = await reader.read('year', { year: 2025 });
  assert.equal(year.calendar.contributions, want.verifiedAnnualTotal);
  assert.equal(year.calendar.longestStreak, want.streak);
});

test('F04: one blocked organization of three reads as 2 of 3 checked, with the native calendar intact', async () => {
  const want = oracle['F04-blocked-organization'];
  const data = buildDataset(cases.f04BlockedOrganization(), 2025);
  const reader = createReader(createFixtureSource(data), data.context);
  const year = await reader.read('year', { year: 2025 });
  const coverage = year.coverage.activity.authoredCommits;
  assert.equal(year.calendar.contributions, want.nativeCalendarTotal);
  assert.equal(coverage.verifiedRepositories, want.organizations.checked);
  assert.equal(coverage.scopedRepositories, want.organizations.known);
  assert.equal(coverage.status, 'partial');
  assert.equal(year.activity.authoredCommits, want.authoredCommitsObserved);
});

for (const [zone, key] of [['Africa/Lagos', 'lagos'], ['UTC', 'utc']] as const) {
  test(`F05 (${zone}): the midnight commit lands on the expected date and native cells do not move`, async () => {
    const want = oracle.F05;
    const data = buildDataset(cases.f05(zone), 2025, Object.keys(want[key]));
    const reader = createReader(createFixtureSource(data), data.context);
    for (const [date, row] of Object.entries(want[key] as Record<string, { records: number; native: number | null }>)) {
      const day = await reader.read('day', { date });
      assert.equal(day.activity.totalRecords, row.records, `${date} records`);
      assert.equal(day.contributionCalendarCount, row.native, `${date} native`);
    }
    const cells = await reader.read('calendar', { year: 2025 });
    assert.equal(cells.length, 365);
    for (let index = 0; index < 365; index++) assert.equal(cells[index]?.contributionCalendarCount, 0, `native cell ${index} stays a verified zero`);
    const january1 = cells.find(cell => cell.period.start === FIRST_OF_YEAR(2025))!;
    assert.equal(january1.activity.totalRecords, want[key]['2025-01-01'].records);
  });
}

// ---- Guard behaviour ----------------------------------------------------------------------------------------------

const dataset = (generation = 'generation-1', accountKey = 'account-fictional-1'): FixtureData => {
  const base = buildDataset(cases.f02(), 2025);
  return { ...base, context: { ...base.context, generation, accountKey } };
};

test('a reply for another account is ignored and never cached', async () => {
  const { source, seen } = counting(createFixtureSource(dataset('generation-1', 'account-fictional-2')));
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('year', { year: 2025 })), 'expired');
  assert.equal(await problemOf(reader.read('year', { year: 2025 })), 'expired');
  assert.equal(seen.calls, 2, 'the rejected reply was not cached');
});

test('returning to an earlier context finds an empty cache', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  await reader.read('years', {});
  reader.setContext(context(2025, { accountKey: 'account-fictional-2' }));
  reader.setContext(context(2025));
  await reader.read('years', {});
  assert.equal(seen.calls, 2, 'nothing from the other account\'s session stayed in memory');
});

test('a caller cannot change what the next caller reads from the cache', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  (await reader.read('years', {})).push(1999);
  assert.deepEqual(await reader.read('years', {}), YEARS);
  assert.equal(seen.calls, 1, 'the second read came from the cache');
});

test('a malformed reply is rejected as invalid, never as a raw exception', async () => {
  const ctx = context(2025);
  const bad: ((id: string) => unknown)[] = [() => null, () => 'text', () => ({}), id => ({ v: 1, id }), () => ({ v: 1, id: 7, context: ctx, result: [] }),
    id => ({ v: 2, id, context: ctx, result: [] }), id => ({ v: 1, id, context: ctx }),
    id => ({ v: 1, id, context: ctx, problem: { code: 'secret-stack' } })];
  for (const make of bad) {
    const reader = createReader(request => Promise.resolve(make(request.id) as Reply), ctx);
    assert.equal(await problemOf(reader.read('years', {})), 'invalid', String(make('read-x') && JSON.stringify(make('read-x'))));
  }
  const throwing = createReader(() => { throw new Error('boom with C:/secret/path'); }, context(2025));
  assert.equal(await problemOf(throwing.read('years', {})), 'unavailable');
});

test('a result of the wrong kind for the operation is rejected', async () => {
  const dayResult = (await createFixtureSource(dataset())({ v: 1, id: 'x', context: dataset().context, operation: 'day', input: { date: '2025-01-01' } }, new AbortController().signal) as { result: object }).result;
  const yearResult = { ...dataset().year[2025] };
  const bad: [string, unknown][] = [
    ['year', {}], ['year', { period: {}, calendar: {}, activity: {}, coverage: {} }], ['year', dayResult], ['month', dayResult],
    ['day', yearResult], ['calendar', [{ period: { start: '2025-01-01' }, calendar: {}, activity: {} }]],
    ['calendar', [{ contributionCalendarCount: 'many', period: { start: '2025-01-01', calendar: { state: 'complete' }, records: { state: 'complete' } }, calendar: { status: 'verified' }, activity: { totalRecords: 0 } }]],
    ['calendar', [{ contributionCalendarCount: 0, period: { start: '2025-01-01', calendar: { state: 'complete' }, records: { state: 'complete' } }, calendar: { status: 'verified' }, activity: { totalRecords: 'none' } }]],
    ['calendar', [{ contributionCalendarCount: 0, period: { start: '2025-01-01', calendar: { state: 'complete' }, records: { state: 'complete' } }, calendar: { status: 7 }, activity: { totalRecords: 0 } }]],
    ['snapshot', { runId: 1 }]
  ];
  for (const [operation, result] of bad) {
    const source: Source = async request => ({ v: 1, id: request.id, context: request.context, result: result as never });
    const input = operation === 'year' ? { year: 2025 } : operation === 'month' ? { year: 2025, month: 1 } : operation === 'day' ? { date: '2025-01-01' } : operation === 'calendar' ? { year: 2025 } : {};
    assert.equal(await problemOf(createReader(source, context(2025)).read(operation as 'year', input as { year: number })), 'invalid', operation + ' ' + JSON.stringify(result).slice(0, 60));
  }
});

test('a verified quiet day reads as a zero-record day, not as unavailable', async () => {
  const data = buildDataset(f01, 2025);
  const reader = createReader(createFixtureSource(data), data.context);
  const day = await reader.read('day', { date: '2025-11-13' });
  assert.equal(day.contributionCalendarCount, 0);
  assert.equal(day.activity.totalRecords, 0);
});

test('two readers on one source never issue the same request id', async () => {
  const ids: string[] = [];
  const inner = createFixtureSource(dataset());
  const source: Source = (request, signal) => { ids.push(request.id); return inner(request, signal); };
  await createReader(source, context(2025)).read('years', {});
  await createReader(source, context(2025)).read('years', {});
  assert.equal(new Set(ids).size, 2, ids.join());
});

test('a failure that arrives after the context changed is reported as expired, not as the old problem', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const source: Source = async () => { await gate; throw new ReadError({ code: 'offline' }); };
  const reader = createReader(source, context(2025));
  const pending = reader.read('years', {});
  await tick();
  reader.setContext(context(2025, { generation: 'generation-2' }));
  release();
  assert.equal(await problemOf(pending), 'expired');
});

test('a getter run during a read cannot move the read to another account', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const options = { get signal(): undefined { reader.setContext(context(2025, { accountKey: 'account-fictional-2' })); return undefined; } };
  assert.equal(await problemOf(reader.read('years', {}, options)), 'expired');
  assert.ok(seen.calls <= 1);
  for (const accountKey of seen.accounts) assert.equal(accountKey, 'account-fictional-1', 'the request kept the identity the read started with');
});

test('a read that started under one context is never dispatched or cached under another', async () => {
  const generations: string[] = [];
  const echo: Source = async request => { generations.push(request.context.generation); return { v: 1, id: request.id, context: request.context, result: YEARS }; };
  const reader = createReader(echo, context(2025));
  const options = { get signal(): undefined { reader.setContext(context(2025, { generation: 'generation-2' })); return undefined; } };
  assert.equal(await problemOf(reader.read('years', {}, options)), 'expired');
  assert.deepEqual(await reader.read('years', {}), YEARS);
  assert.deepEqual(generations, ['generation-2'], 'the stale read was never dispatched and the new read asked its own question');
});

test('a read whose getter moved the reader away and back is expired and leaves nothing behind', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const options = { get signal(): undefined {
    reader.setContext(context(2025, { accountKey: 'account-fictional-2' }));
    reader.setContext(context(2025));
    return undefined;
  } };
  assert.equal(await problemOf(reader.read('years', {}, options)), 'expired');
  assert.equal(seen.calls, 0, 'the stale read was never dispatched');
  assert.deepEqual(await reader.read('years', {}), YEARS);
  assert.equal(seen.calls, 1);
});

test('a result must be the one that was asked for: month, year, day and calendar are tied to their request', async () => {
  const data = dataset();
  const answer = async (operation: string, input: object) => (await createFixtureSource(data)({ v: 1, id: 'x', context: data.context, operation, input } as never, new AbortController().signal) as { result: unknown }).result;
  const calendar2025 = data.calendar[2025];
  const cases: [string, object, unknown][] = [
    ['month', { year: 2025, month: 1 }, await answer('year', { year: 2025 })],
    ['month', { year: 2025, month: 2 }, await answer('month', { year: 2025, month: 1 })],
    ['year', { year: 2024 }, await answer('year', { year: 2025 })],
    ['day', { date: '2025-01-02' }, await answer('day', { date: '2025-01-01' })],
    ['calendar', { year: 2024 }, calendar2025],
    ['calendar', { year: 2025 }, calendar2025.slice(0, 364)],
    ['calendar', { year: 2025 }, [...calendar2025, calendar2025[0]]],
    ['calendar', { year: 2025 }, [...calendar2025].reverse()],
    ['year', { year: 2025 }, { ...data.year[2025], calendar: { ...data.year[2025].calendar, status: 'made-up' } }],
    ['year', { year: 2025 }, { ...data.year[2025], calendar: { ...data.year[2025].calendar, expectedDays: -1 } }],
    ['year', { year: 2025 }, (({ languages, ...rest }) => rest)(data.year[2025])]
  ];
  for (const [operation, input, result] of cases) {
    const source: Source = async request => ({ v: 1, id: request.id, context: request.context, result: result as never });
    assert.equal(await problemOf(createReader(source, context(2025)).read(operation as 'year', input as { year: number })), 'invalid', operation + JSON.stringify(input));
  }
});

test('a fixture source keeps its own copy of the data it was made from', async () => {
  const data = dataset();
  const source = createFixtureSource(data);
  data.context.accountKey = 'account-fictional-2';
  data.years.push(1999);
  const reader = createReader(source, context(2025));
  assert.deepEqual(await reader.read('years', {}), YEARS);
});

test('a throwing getter in a problem or an input is invalid, not a raw exception', async () => {
  const thrower: Source = async request => ({ v: 1, id: request.id, context: request.context,
    problem: { get code(): string { throw new Error('C:/secret/path'); } } as never });
  assert.equal(await problemOf(createReader(thrower, context(2025)).read('years', {})), 'invalid');
  const hostile = new ReadError({ code: 'offline' });
  Object.defineProperty(hostile, 'problem', { get(): never { throw new Error('C:/secret/path'); } });
  const failing: Source = () => Promise.reject(hostile);
  assert.equal(await problemOf(createReader(failing, context(2025)).read('years', {})), 'invalid');
  const input = { get year(): number { throw new Error('boom'); } };
  assert.equal(await problemOf(createReader(createFixtureSource(dataset()), context(2025)).read('year', input as never)), 'invalid');
});

test('a getter that aborts the caller during the input copy stops the read before the source is called', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const controller = new AbortController();
  const input = { get year() { controller.abort(); return 2025; } };
  assert.equal(await problemOf(reader.read('year', input, { signal: controller.signal })), 'cancelled');
  assert.equal(seen.calls, 0);
});

test('an already aborted signal never reaches the source, and the fixture refuses an aborted call', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('years', {}, { signal: AbortSignal.abort() })), 'cancelled');
  assert.equal(seen.calls, 0);
  const data = dataset();
  await assert.rejects(createFixtureSource(data)({ v: 1, id: 'x', context: data.context, operation: 'years', input: {} }, AbortSignal.abort()));
});

test('a problem reply passes only the documented fields', async () => {
  const leaky: Source = async request => ({ v: 1, id: request.id, context: request.context,
    problem: { code: 'rate', retryAt: '2026-01-15T12:05:00Z', stack: 'C:/secret/path', token: 'abc' } as never });
  const error = await createReader(leaky, context(2025)).read('years', {}).catch(caught => caught);
  assert.deepEqual(error.problem, { code: 'rate', retryAt: '2026-01-15T12:05:00Z' });
  const wordy: Source = async request => ({ v: 1, id: request.id, context: request.context,
    problem: { code: 'rate', retryAt: 'soon', source: 'C:/secret/path/'.repeat(10) } as never });
  assert.deepEqual((await createReader(wordy, context(2025)).read('years', {}).catch(caught => caught)).problem, { code: 'rate' }, 'unparseable time and long label are dropped');
});

test('a caller cannot change the fixture through a result', async () => {
  const data = dataset();
  const reader = createReader(createFixtureSource(data), data.context);
  const years = await reader.read('years', {});
  years.push(1999);
  const again = createReader(createFixtureSource(data), data.context);
  assert.deepEqual(await again.read('years', {}), YEARS);
});

test('a reply that differs only in generation is ignored', async () => {
  const reader = createReader(createFixtureSource(dataset('generation-2')), context(2025, { generation: 'generation-1' }));
  assert.equal(await problemOf(reader.read('years', {})), 'expired');
});

test('A to B to A: a late reply from the first A is not delivered', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const inner = createFixtureSource(dataset());
  const late: Source = async (request, signal) => { await gate; return inner(request, new AbortController().signal); };
  const reader = createReader(late, context(2025));
  const pending = reader.read('years', {});
  await tick();
  reader.setContext(context(2025, { accountKey: 'account-fictional-2' }));
  reader.setContext(context(2025));
  release();
  assert.equal(await problemOf(pending), 'expired');
});

test('a source that ignores the abort cannot leave a caller waiting after a context change', async () => {
  const hung: Source = () => new Promise(() => {});
  const reader = createReader(hung, context(2025));
  const pending = reader.read('years', {});
  await tick();
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(await problemOf(pending), 'expired');
});

test('changing the context before the source starts never calls the source', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const pending = reader.read('years', {});
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(await problemOf(pending), 'expired');
  assert.equal(seen.calls, 0);
});

test('mutating the context object after creation does not change what the guard expects', async () => {
  const mine = context(2025);
  const reader = createReader(createFixtureSource(dataset()), mine);
  mine.accountKey = 'account-fictional-2';
  assert.deepEqual(await reader.read('years', {}), YEARS, 'the guard kept its own copy');
});

test('setContext keeps its own copy of the context it is given', async () => {
  const reader = createReader(createFixtureSource(dataset('generation-2')), context(2025, { generation: 'generation-1' }));
  const next = context(2025, { generation: 'generation-2' });
  reader.setContext(next);
  next.generation = 'generation-1';
  assert.deepEqual(await reader.read('years', {}), YEARS);
});

test('a retry started from the abort callback of the last waiter starts a new read', async () => {
  const inner = createFixtureSource(dataset());
  let retry: Promise<number[]> | undefined;
  let reader: ReturnType<typeof createReader>;
  let first = true;
  const source: Source = (request, signal) => {
    if (!first) return inner(request, signal);
    first = false;
    signal.addEventListener('abort', () => { retry = reader.read('years', {}); });
    return new Promise(() => {});
  };
  const { source: counted, seen } = counting(source);
  reader = createReader(counted, context(2025));
  const controller = new AbortController();
  const pending = reader.read('years', {}, { signal: controller.signal });
  await tick();
  controller.abort();
  assert.equal(await problemOf(pending), 'cancelled');
  assert.deepEqual(await retry, YEARS);
  assert.equal(seen.calls, 2);
});

test('an unhandled rejection never escapes when the source throws at once', async () => {
  const seen: unknown[] = [];
  const catcher = (reason: unknown) => seen.push(reason);
  process.on('unhandledRejection', catcher);
  try {
    let reader: ReturnType<typeof createReader>;
    const source: Source = () => { reader.setContext(context(2025, { generation: 'generation-2' })); throw new Error('boom'); };
    reader = createReader(source, context(2025));
    assert.equal(await problemOf(reader.read('years', {})), 'expired');
    await tick(); await tick();
  } finally {
    process.off('unhandledRejection', catcher);
  }
  assert.deepEqual(seen, []);
});

test('a reply getter is read once: the checked value is the delivered value', async () => {
  let reads = 0;
  const source: Source = async request => ({ v: 1, id: request.id, context: request.context,
    get result() { return ++reads === 1 ? [2025] : 'wrong'; } } as never);
  assert.deepEqual(await createReader(source, context(2025)).read('years', {}), [2025]);
});

test('a throwing getter in a reply is invalid, not a raw error', async () => {
  const source: Source = async request => ({ v: 1, id: request.id, context: request.context,
    get result(): never { throw new Error('C:/secret/path'); } } as never);
  assert.equal(await problemOf(createReader(source, context(2025)).read('years', {})), 'invalid');
});

test('a bad context given to setContext leaves pending reads cancellable and the reader unchanged', async () => {
  const reader = createReader(() => new Promise(() => {}), context(2025));
  const pending = reader.read('years', {});
  await tick();
  assert.throws(() => reader.setContext({ ...context(2025, { accountKey: 'b' }), get zone(): string { throw new Error('bad'); } }));
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(await problemOf(pending), 'expired');
});

test('the signal captured at the start is the one cleaned up and the one honoured', async () => {
  const data = dataset();
  const reader = createReader(createFixtureSource(data), data.context);
  const first = new AbortController();
  const options = { signal: first.signal };
  const pending = reader.read('years', {}, options);
  options.signal = new AbortController().signal;
  await pending;
  assert.equal(getEventListeners(first.signal, 'abort').length, 0);
  const late = new AbortController();
  const aborted = reader.read('years', {}, { signal: late.signal });
  late.abort();
  assert.equal(await problemOf(aborted), 'cancelled', 'an abort before delivery wins over the value');
});

test('the abort listener is removed after every outcome', async () => {
  const reader = createReader(createFixtureSource(dataset()), context(2025));
  for (const [operation, input] of [['years', {}], ['day', { date: '2025-06-01' }]] as const) {
    const controller = new AbortController();
    await reader.read(operation as 'years', input as {}, { signal: controller.signal }).catch(() => {});
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0, operation);
  }
});

test('input: only own string keys reach the source, and an array is not an input', async () => {
  const inner = createFixtureSource(dataset());
  const inputs: object[] = [];
  const source: Source = (request, signal) => { inputs.push(request.input); return inner(request, signal); };
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('years', { [Symbol('extra')]: 1 } as never)), 'resolved');
  assert.equal(await problemOf(reader.read('snapshot', Object.create({ extra: 1 }))), 'resolved', 'an inherited key is not sent');
  assert.equal(await problemOf(reader.read('snapshot', [] as never)), 'invalid');
  assert.equal(inputs.length, 2);
  for (const input of inputs) assert.deepEqual([Reflect.ownKeys(input), Object.isFrozen(input)], [[], true]);
});

test('a finished read is not aborted when the context changes later', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  await reader.read('years', {});
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(seen.signals[0].aborted, false);
});

test('the context a source receives is frozen', async () => {
  const inner = createFixtureSource(dataset());
  const tamper: Source = (request, signal) => { (request.context as Context).accountKey = 'account-fictional-2'; return inner(request, signal); };
  assert.equal(await problemOf(createReader(tamper, context(2025)).read('years', {})), 'unavailable');
});

test('a value is not delivered when the context changed after the read started, even from the cache', async () => {
  const reader = createReader(createFixtureSource(dataset()), context(2025));
  await reader.read('years', {});
  const second = reader.read('years', {}); // joins the finished cache entry
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(await problemOf(second), 'expired');
});

test('a source cannot rewrite the request it receives', async () => {
  const inner = createFixtureSource(dataset());
  const tamper: Source = async (request, signal) => { (request as { id: string }).id = 'read-0'; return inner(request, signal); };
  const reader = createReader(tamper, context(2025));
  assert.equal(await problemOf(reader.read('years', {})), 'unavailable', 'the frozen request refuses the write');
});

test('a result of the wrong kind is rejected, not cached', async () => {
  const wrong: Source = async request => ({ v: 1, id: request.id, context: request.context, result: { runId: 'r' } as never });
  const { source, seen } = counting(wrong);
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('years', {})), 'invalid');
  assert.equal(await problemOf(reader.read('years', {})), 'invalid');
  assert.equal(seen.calls, 2);
  const inherited: Source = async request => ({ v: 1, id: request.id, context: request.context, __proto__: { result: [2025] } } as never);
  assert.equal(await problemOf(createReader(inherited, context(2025)).read('years', {})), 'invalid');
});

test('a result that cannot be copied is rejected and retried, not cached', async () => {
  const bad: Source = async request => ({ v: 1, id: request.id, context: request.context, result: Object.assign([2025], { extra: () => 1 }) as never });
  const { source, seen } = counting(bad);
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('years', {})), 'invalid');
  assert.equal(await problemOf(reader.read('years', {})), 'invalid');
  assert.equal(seen.calls, 2);
});

test('a source that keeps and later changes its result cannot change the cache', async () => {
  const kept: number[] = [2024, 2025];
  const source: Source = async request => ({ v: 1, id: request.id, context: request.context, result: kept as never });
  const reader = createReader(source, context(2025));
  assert.deepEqual(await reader.read('years', {}), [2024, 2025]);
  kept.push(1999);
  assert.deepEqual(await reader.read('years', {}), [2024, 2025]);
});

test('input is read once: a getter cannot show the guard one year and the source another', async () => {
  let reads = 0;
  const input = { get year() { return ++reads === 1 ? 2025 : 2024; } };
  const seenYears: number[] = [];
  const inner = createFixtureSource(dataset());
  const source: Source = (request, signal) => { seenYears.push((request.input as { year: number }).year); return inner(request, signal); };
  await createReader(source, context(2025)).read('year', input as { year: number });
  assert.deepEqual(seenYears, [2025]);
});

test('key lists are compared as lists: one key named "month,year" is not two keys', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('snapshot', { '': 1 } as never)), 'invalid');
  assert.equal(await problemOf(reader.read('month', { 'month,year': 1 } as never)), 'invalid');
  assert.equal(seen.calls, 0);
});

test('a signal that is already aborted rejects with cancelled, not a raw reason', async () => {
  const reader = createReader(createFixtureSource(dataset()), context(2025));
  assert.equal(await problemOf(reader.read('years', {}, { signal: AbortSignal.abort('stop') })), 'cancelled');
});

test('cancelling the only waiter of a source that ignores the abort drops the entry, so a retry asks again', async () => {
  const inner = createFixtureSource(dataset());
  let first = true;
  const ignoring: Source = (request, signal) => first ? (first = false, new Promise(() => {})) : inner(request, signal);
  const { source, seen } = counting(ignoring);
  const reader = createReader(source, context(2025));
  const controller = new AbortController();
  const pending = reader.read('years', {}, { signal: controller.signal });
  await tick();
  controller.abort();
  assert.equal(await problemOf(pending), 'cancelled');
  assert.deepEqual(await reader.read('years', {}), YEARS);
  assert.equal(seen.calls, 2, 'the retry did not join the cancelled read');
});

test('the fixture source gives out copies of its data', async () => {
  const data = dataset();
  const source = createFixtureSource(data);
  const request = { v: 1 as const, id: 'read-1', context: data.context, operation: 'years' as const, input: {} };
  const first = await source(request, new AbortController().signal) as { result: number[] };
  first.result.push(1999);
  const second = await source(request, new AbortController().signal) as { result: number[] };
  assert.deepEqual(second.result, YEARS);
  (first as unknown as { context: Context }).context.accountKey = 'account-fictional-2';
  const third = await source(request, new AbortController().signal);
  assert.equal(third.context.accountKey, 'account-fictional-1', 'the reply context is a copy');
});

test('a reply that echoes another request id is ignored', async () => {
  const inner = createFixtureSource(dataset());
  const stale: Source = async (request, signal) => ({ ...(await inner(request, signal)), id: 'read-0' }) as Reply;
  const reader = createReader(stale, context(2025));
  assert.equal(await problemOf(reader.read('years', {})), 'expired');
});

test('an old generation is ignored: pending reads abort, the cache clears and a late reply never lands', async () => {
  const old = createFixtureSource(dataset('generation-1'));
  const fresh = createFixtureSource(dataset('generation-2'));
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const signals: AbortSignal[] = [];
  const routed: Source = async (request: Request, signal) => {
    calls.push(request.context.generation);
    signals.push(signal);
    if (request.context.generation === 'generation-1') { await gate; return old(request, new AbortController().signal); }
    return fresh(request, signal);
  };
  const reader = createReader(routed, context(2025, { generation: 'generation-1' }));
  const pending = reader.read('year', { year: 2025 });
  await tick();
  reader.setContext(context(2025, { generation: 'generation-2' }));
  assert.equal(signals[0].aborted, true, 'the source saw the abort');
  release();
  assert.equal(await problemOf(pending), 'expired');
  const year = await reader.read('year', { year: 2025 });
  assert.equal(year.calendar.contributions, 10);
  assert.deepEqual(calls, ['generation-1', 'generation-2']);
});

test('changing the account clears cached results', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  await reader.read('years', {});
  await reader.read('years', {});
  assert.equal(seen.calls, 1);
  reader.setContext(context(2025, { accountKey: 'account-fictional-2' }));
  assert.equal(await problemOf(reader.read('years', {})), 'expired', 'the fixture still belongs to account 1');
  assert.equal(seen.calls, 2, 'the old cache was not reused for another account');
});

test('a rejected read is dropped and the retry asks the source again', async () => {
  const inner = createFixtureSource(dataset());
  let fail = true;
  const flaky: Source = (request, signal) => {
    if (fail) { fail = false; return Promise.reject(new ReadError({ code: 'offline' })); }
    return inner(request, signal);
  };
  const { source, seen } = counting(flaky);
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('years', {})), 'offline');
  assert.deepEqual(await reader.read('years', {}), YEARS);
  await reader.read('years', {});
  assert.equal(seen.calls, 2, 'the third call used the cache');
});

test('a problem reply keeps its code and is retried', async () => {
  const inner = createFixtureSource(dataset());
  let first = true;
  const busy: Source = async (request, signal) => first
    ? (first = false, { v: 1, id: request.id, context: request.context, problem: { code: 'busy', retryAt: '2026-01-15T12:01:00Z' } })
    : inner(request, signal);
  const reader = createReader(busy, context(2025));
  const error = await reader.read('years', {}).catch(caught => caught);
  assert.ok(error instanceof ReadError);
  assert.deepEqual(error.problem, { code: 'busy', retryAt: '2026-01-15T12:01:00Z' });
  assert.deepEqual(await reader.read('years', {}), YEARS);
});

test('two identical reads at once share one source call', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const [a, b] = await Promise.all([reader.read('year', { year: 2025 }), reader.read('year', { year: 2025 })]);
  assert.equal(seen.calls, 1);
  assert.deepEqual(a, b);
});

test('cancelling rejects with cancelled, the source sees the abort and the entry is dropped', async () => {
  const slow: Source = (_request, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  const { source, seen } = counting(slow);
  const reader = createReader(source, context(2025));
  const controller = new AbortController();
  const pending = reader.read('years', {}, { signal: controller.signal });
  await tick();
  controller.abort();
  assert.equal(await problemOf(pending), 'cancelled');
  assert.equal(seen.signals[0].aborted, true);
  const second = reader.read('years', {}, { signal: AbortSignal.timeout(20) }).catch(() => 'second');
  assert.equal(await second, 'second');
  assert.equal(seen.calls, 2, 'the cancelled entry was dropped');
});

test('one waiter cancelling does not stop a read another waiter still needs', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  const controller = new AbortController();
  const cancelled = reader.read('years', {}, { signal: controller.signal });
  const kept = reader.read('years', {});
  controller.abort();
  assert.equal(await problemOf(cancelled), 'cancelled');
  assert.deepEqual(await kept, YEARS);
  assert.equal(seen.signals[0].aborted, false);
  await reader.read('years', {});
  assert.equal(seen.calls, 1);
});

test('invalid input is rejected before any request leaves the app', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  for (const [operation, input] of [['year', { year: 99999 }], ['month', { year: 2025, month: 13 }], ['day', { date: '2025-02-30' }],
    ['day', { date: '0001-01-01' }], ['month', { year: 2025, month: 0 }], ['month', { year: 2025, month: 1, extra: 1 }], ['day', { date: '2025-13-01' }], ['day', { date: '2025-00-10' }], ['day', { date: '2025-01-32' }], ['year', { year: 2025, extra: 1 }], ['year', { year: 2025.5 }], ['year', { year: Number.NaN }], ['year', JSON.parse('{"year":2025,"__proto__":1}')], ['calendar', { year: '2025' }], ['nonsense', {}]] as const) {
    assert.equal(await problemOf(reader.read(operation as 'year', input as { year: number })), 'invalid', JSON.stringify([operation, input]));
  }
  assert.equal(seen.calls, 0);
});

test('a missing date answers unavailable and is not cached as a value', async () => {
  const { source, seen } = counting(createFixtureSource(dataset()));
  const reader = createReader(source, context(2025));
  assert.equal(await problemOf(reader.read('day', { date: '2024-06-01' })), 'unavailable');
  assert.equal(await problemOf(reader.read('day', { date: '2024-06-01' })), 'unavailable');
  assert.equal(seen.calls, 2);
});

test('the fixture reader makes no network call', async () => {
  const forbidden = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage|indexedDB|document|window|navigator|process|require)\b|\bimport\s*\(|node:/;
  for (const folder of ['contracts', 'readers']) {
    for (const file of readdirSync(new URL(`../../src/${folder}/`, import.meta.url))) {
      const text = readFileSync(new URL(`../../src/${folder}/${file}`, import.meta.url), 'utf8');
      assert.doesNotMatch(text.replace(/\/\/.*$/gm, ''), forbidden, `${folder}/${file}`);
    }
  }
  const original = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('network call'); };
  try {
    const data = dataset();
    const reader = createReader(createFixtureSource(data), data.context);
    await reader.read('snapshot', {});
    await reader.read('year', { year: 2025 });
  } finally {
    globalThis.fetch = original;
  }
});
