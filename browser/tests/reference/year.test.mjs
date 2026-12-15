import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const root = resolve(process.env.LOOPFOLIO_ROOT ?? '.');
const reference = JSON.parse(await readFile(new URL('./year-2025.json', import.meta.url), 'utf8'));
const sample = await import(pathToFileURL(resolve(root, 'demo/year.ts')).href);

test('F01: fictional year matches the frozen case values', () => {
  const expected = { ...reference };
  if (process.env.LOOPFOLIO_WRONG_COUNT === '1') expected.contributions++;
  assert.equal(sample.contributions, expected.contributions, '2025 native contributions');
  assert.equal(sample.activeDays, expected.activeDays, '2025 active dates');
  const january1 = Date.UTC(expected.year, 0, 1);
  assert.deepEqual(sample.days.map(({ date }) => date.valueOf()),
    Array.from({ length: expected.days }, (_, index) => january1 + index * 86_400_000));
  assert.deepEqual(sample.months.map(month => month.reduce((sum, day) => sum + day.contributions, 0)),
    expected.months);
  assert.deepEqual(sample.stats.map(stat => stat.kind), expected.kinds);
  assert.deepEqual(sample.stats.map(stat => stat.total), expected.annualTotals);
  assert.deepEqual(sample.stats.map(stat => stat.dates), expected.annualDates);
  for (const [key, date] of [['november12', '2025-11-12'], ['november13', '2025-11-13']]) {
    const day = sample.days.find(day => day.date.toISOString().startsWith(date));
    assert.ok(day, date);
    assert.deepEqual({
      contributions: day.contributions,
      records: day.records,
      totalRecords: day.records.reduce((sum, count) => sum + count, 0),
    }, expected[key], date);
  }
});
