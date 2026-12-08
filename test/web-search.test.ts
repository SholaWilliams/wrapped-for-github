import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDate, search } from '../web/src/lib/search.ts';

const years = [2022, 2023, 2024, 2025];
const repos = [
  { id: 1, fullName: 'me/api-gateway', visibility: 'PUBLIC' },
  { id: 2, fullName: 'me/reactor', visibility: 'PRIVATE' },
  { id: 3, fullName: 'me/small-api', visibility: 'PUBLIC' },
  { id: 4, fullName: 'me/notes', visibility: 'PUBLIC' }
];

test('dates are read in every documented form', () => {
  assert.deepEqual(parseDate('2024-03-31', years), { kind: 'day', date: '2024-03-31' });
  assert.deepEqual(parseDate('31 March 2024', years), { kind: 'day', date: '2024-03-31' });
  assert.deepEqual(parseDate('March 31, 2024', years), { kind: 'day', date: '2024-03-31' });
  assert.deepEqual(parseDate('march 2024', years), { kind: 'month', period: '2024-03' });
  assert.deepEqual(parseDate('2023-5', years), { kind: 'month', period: '2023-05' });
  assert.deepEqual(parseDate('2024', years), { kind: 'year', year: 2024 });
});

test('dates outside the archive or not on the calendar are not offered', () => {
  assert.equal(parseDate('2019', years), null);
  assert.equal(parseDate('2024-02-30', years), null);
  assert.equal(parseDate('2024-03-00', years), null);
  assert.equal(parseDate('2024-13', years), null);
  assert.equal(parseDate('smarch 2024', years), null);
  assert.equal(parseDate('31 March 2030', years), null);
});

test('a date result routes by precision', () => {
  assert.equal(search('2023-05-01', years, repos, [])[0].href, '/day/2023-05-01');
  assert.equal(search('March 2024', years, repos, [])[0].href, '/explore/analytics?period=2024-03');
  assert.equal(search('2025', years, repos, [])[0].href, '/story/2025');
  assert.deepEqual(search('2019', years, repos, []), []);
});

test('repositories rank by match quality and route to the detail page', () => {
  const hits = search('api', years, repos, []);
  assert.deepEqual(hits.map(h => h.label), ['me/api-gateway', 'me/small-api']);
  assert.equal(hits[0].href, '/explore/repositories/1');
  assert.deepEqual(search('react', years, repos, []).map(h => h.detail), ['Private repository']);
  assert.deepEqual(search('', years, repos, ['React']), []);
  assert.deepEqual(search('zzz', years, repos, ['React']), []);
});

test('frameworks route to the stack explorer and rank first on an exact name', () => {
  const hits = search('React', years, repos, ['React', 'React', 'Vue']);
  assert.deepEqual(hits.map(h => [h.kind, h.href]), [['framework', '/explore/stack'], ['repository', '/explore/repositories/2']]);
});
