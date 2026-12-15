// Loopfolio B02: the public pages use one real fictional year. This keeps the browser copy equal to demo/year.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as demo from '../../../demo/year.ts';
import * as pub from '../../src/public/year.ts';

test('the browser sample year matches the shared data in demo/year.ts', () => {
  assert.deepEqual(pub.days, demo.days);
  assert.deepEqual(pub.months, demo.months);
  assert.deepEqual(pub.stats, demo.stats);
  assert.equal(pub.contributions, demo.contributions);
  assert.equal(pub.activeDays, demo.activeDays);
  assert.equal(pub.highlight, demo.highlight);
  assert.equal(pub.formatDate(pub.days[pub.highlight].date), '12 November');
  for (let value = 0; value <= 12; value++) assert.equal(pub.level(value), demo.level(value));
});

test('the verified fictional facts used by the public pages', () => {
  assert.equal(pub.contributions, 1455);
  assert.equal(pub.activeDays, 214);
  const day = pub.days[pub.highlight];
  assert.equal(day.contributions, 46);
  assert.deepEqual(day.records, [23, 5, 4, 0]);
  const monthly = pub.months.map(month => month.reduce((sum, d) => sum + d.contributions, 0));
  assert.deepEqual(monthly, [106, 114, 110, 89, 123, 117, 96, 123, 137, 115, 195, 130]);
  const peak = monthly.reduce((best, value, i) => (value > monthly[best] ? i : best), 0);
  assert.equal(peak, 10);
  assert.equal(pub.months[peak][0].date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }), 'November');
  assert.equal(monthly[peak], 195);
});

test('the calendar includes 13 November as a verified zero', () => {
  const next = pub.days[pub.highlight + 1];
  assert.equal(pub.formatDate(next.date), '13 November');
  assert.equal(next.contributions, 0);
  assert.deepEqual(next.records, [0, 0, 0, 0]);
});
