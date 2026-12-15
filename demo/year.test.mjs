import test from 'node:test';
import assert from 'node:assert/strict';
import {
  days,
  months,
  highlight,
  contributions,
  activeDays,
  stats,
  duration,
  sceneAt,
  scenes,
} from './year.ts';

test('the sample year has one row for each calendar day', () => {
  assert.equal(days.length, 365);
  assert.equal(new Set(days.map((d) => d.date.toISOString())).size, 365);
  assert.deepEqual(months.flat(), days);
  assert.equal(contributions, 1455);
  assert.equal(activeDays, 214);
});

test('12 November has separate calendar and project totals', () => {
  const d = days[highlight];
  assert.equal(d.date.toISOString().slice(0, 10), '2025-11-12');
  assert.equal(d.contributions, 46);
  assert.deepEqual(
    days.filter((day) => day.contributions >= 46),
    [d],
  );
  assert.deepEqual(d.records, [23, 5, 4, 0]);
  assert.equal(
    d.records.reduce((a, b) => a + b),
    32,
  );
});

test('four fictional work types meet the numerical thresholds for The Ensemble', () => {
  assert.deepEqual(
    stats.map((s) => s.total),
    [412, 86, 42, 8],
  );
  assert.ok(stats.every((s) => s.total >= 5 && s.dates >= 3));
});

test('every cue changes chapters at the intended instant, including after a seek', () => {
  assert.deepEqual(
    scenes.map((s) => s.at),
    [0, 4.7, 10.38, 13.1, 16.8, 21.59, 26.7, 33],
  );
  scenes.forEach(({ at }, i) => {
    assert.equal(sceneAt(at), i);
    assert.equal(sceneAt(at - 0.001), i - 1);
  });
  assert.equal(sceneAt(duration), 7);
});
