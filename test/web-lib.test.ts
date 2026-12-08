import assert from 'node:assert/strict';
import test from 'node:test';
import { level, levelRanges, monthStarts, thresholds, weekOf } from '../web/src/lib/calendar.ts';
import { cellState, cellWords, fullDate, recordFigure, sealed, setTimeZone, zoneName } from '../web/src/lib/format.ts';
import type { CalendarCell } from '../web/src/lib/api.ts';

setTimeZone('Africa/Lagos');

test('intensity thresholds follow the data contract', () => {
  assert.deepEqual(thresholds([0, 1, 0]), [1]);
  assert.deepEqual(thresholds([1, 3]), [1, 3]);
  assert.equal(level(3, [1, 3]), 2);
  const uppers = thresholds([1, 1, 2, 2, 3, 4, 5, 8, 9, 51]);
  assert.deepEqual(uppers, [2, 3, 8, 51]);
  assert.deepEqual([1, 2, 3, 4, 8, 9, 51, 60].map(c => level(c, uppers)), [1, 1, 2, 3, 3, 4, 4, 4]);
  assert.deepEqual(levelRanges([1, 1, 2, 5]), [{ level: 1, from: 1, to: 1 }, { level: 3, from: 2, to: 2 }, { level: 4, from: 3, to: 5 }]);
});

test('calendar weeks start on Sunday with 1 January in week 0', () => {
  assert.equal(weekOf('2026-01-01'), 0);
  assert.equal(weekOf('2026-01-04'), 1);
  assert.equal(weekOf('2026-12-31'), 52);
  assert.equal(weekOf('2028-12-31'), 53);
  assert.equal(monthStarts(2026).length, 12);
});

const cell = (count: number | null, status: 'verified' | 'partial' | 'unavailable', state: 'complete' | 'partial' | 'unobserved',
  records = 0): CalendarCell => ({ contributionCalendarCount: count, calendar: { status }, activity: { totalRecords: records },
  period: { start: '2026-12-06', calendar: { state }, records: { state } } });

test('verified zero, partial, unavailable and unobserved keep distinct words', () => {
  assert.equal(cellWords(cell(0, 'verified', 'complete'), 'github'), 'No contributions');
  assert.equal(cellWords(cell(1, 'verified', 'complete'), 'github'), '1 contribution');
  assert.equal(cellWords(cell(4, 'partial', 'partial'), 'github'), '4 contributions so far');
  assert.equal(cellWords(cell(null, 'unavailable', 'complete'), 'github'), 'Not verified');
  assert.equal(cellState(cell(null, 'unavailable', 'unobserved'), 'github'), 'unobserved');
  assert.equal(cellWords(cell(0, 'verified', 'complete', 0), 'lagos'), 'No records');
  assert.equal(recordFigure(0, 'unavailable'), 'Not recorded');
  assert.equal(recordFigure(3, 'partial'), 'At least 3');
  assert.equal(recordFigure(0, 'verified'), 'None recorded');
});

test('dates keep GitHub civil dates and archive-zone instants apart', () => {
  assert.equal(fullDate('2026-10-15'), 'Thursday 15 October 2026');
  assert.equal(sealed('2026-12-06T22:12:18.537Z'), '6 December 2026, 23:12 Lagos time');
});

test('zoneName reads the last part of the IANA name', () => {
  setTimeZone('America/New_York');
  assert.equal(zoneName(), 'New York');
  setTimeZone('Africa/Lagos');
});
