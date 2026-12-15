// Loopfolio B01: routes and return handles, without a browser.
// Run: node --test browser/tests/navigation/places.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHandleStore, entryPlace } from '../../src/shell/places.ts';
import { appRoute, headerLinks, publicRoutes, routeFor } from '../../src/shell/routes.ts';

test('there are exactly five public URLs and one private shell', () => {
  assert.deepEqual(publicRoutes.map(route => route.path), ['/', '/demo', '/how-it-works', '/soundtrack', '/privacy']);
  assert.equal(routeFor('/app').kind, 'app');
  assert.equal(routeFor('/app/').kind, 'app');
  assert.deepEqual(headerLinks.map(route => route.path), ['/how-it-works', '/soundtrack', '/privacy']);
});

test('anything else is not a page, including a callback path that does not exist yet', () => {
  for (const path of ['/nope', '/app/callback', '/demo/x', '//', '/App', '/how-it-works/extra']) assert.equal(routeFor(path).kind, 'missing', path);
  assert.equal(routeFor('/demo/').path, '/demo');
});

test('titles are fixed words: no route title holds a digit, a date or an account word', () => {
  for (const route of [...publicRoutes, appRoute, routeFor('/nope')]) {
    assert.doesNotMatch(route.title, /\d|ayo|account|github|@|token/i, route.title);
    assert.match(route.title, /loopfolio/);
  }
});

test('a handle returns a copy of the place it was saved with, and a changed copy changes nothing', () => {
  const store = createHandleStore();
  const handle = store.save({ ...entryPlace, view: 'chapter', chapter: 2, day: '2025-03-04', focus: 'cell-2025-03-04', scroll: 120 });
  const first = store.read(handle)!;
  assert.deepEqual(first, { view: 'chapter', chapter: 2, day: '2025-03-04', week: 0, focus: 'cell-2025-03-04', scroll: 120 });
  first.day = null;
  assert.equal(store.read(handle)!.day, '2025-03-04');
});

test('handles are opaque: random, distinct, and carry nothing of the place', () => {
  const store = createHandleStore();
  const place = { ...entryPlace, view: 'chapter' as const, day: '2025-03-04' };
  const handles = Array.from({ length: 50 }, () => store.save(place));
  assert.equal(new Set(handles).size, 50);
  // Random bytes written as base 36: no separator, no word, no date can be in there by construction.
  for (const handle of handles) assert.match(handle, /^[0-9a-z]{18}$/);
});

test('every public path resolves to itself as a public page', () => {
  for (const route of publicRoutes) {
    const found = routeFor(route.path);
    assert.deepEqual([found.kind, found.path, found.title], ['public', route.path, route.title]);
  }
});

test('a place is copied when it is saved, so changing the original later changes nothing', () => {
  const store = createHandleStore();
  const place = { ...entryPlace, day: '2025-03-04' };
  const handle = store.save(place);
  place.day = null;
  assert.equal(store.read(handle)!.day, '2025-03-04');
});

test('the places in use stay: reading or updating a place protects it from eviction', () => {
  const store = createHandleStore({ limit: 3 });
  const a = store.save(entryPlace), b = store.save(entryPlace), c = store.save(entryPlace);
  store.read(a);              // a is in use again
  const d = store.save(entryPlace);   // b is now the least recently used
  assert.equal(store.read(b), undefined);
  assert.notEqual(store.read(a), undefined);
  store.update(c, { scroll: 5 });     // c is in use again
  store.save(entryPlace);             // d is now the least recently used
  assert.equal(store.read(d), undefined);
  assert.notEqual(store.read(c), undefined);
});

test('an unknown, forged, wrong-typed or evicted handle reads as lost', () => {
  const store = createHandleStore({ limit: 3 });
  const first = store.save(entryPlace);
  for (const bad of [undefined, null, 7, {}, [], 'forged', '']) assert.equal(store.read(bad), undefined, String(bad));
  store.save(entryPlace); store.save(entryPlace); store.save(entryPlace);
  assert.equal(store.size, 3);
  assert.equal(store.read(first), undefined, 'the oldest place was evicted');
});

test('an id is never reused for another place', () => {
  const ids = ['same', 'same', 'other'];
  const store = createHandleStore({ makeId: () => ids.shift()! });
  const a = store.save({ ...entryPlace, chapter: 1 });
  const b = store.save({ ...entryPlace, chapter: 2 });
  assert.notEqual(a, b);
  assert.equal(store.read(a)!.chapter, 1);
  assert.equal(store.read(b)!.chapter, 2);
});

test('update changes a saved place, and updating a lost handle does nothing', () => {
  const store = createHandleStore();
  const handle = store.save(entryPlace);
  store.update(handle, { focus: 'cell-2025-01-06', scroll: 50 });
  assert.deepEqual([store.read(handle)!.focus, store.read(handle)!.scroll], ['cell-2025-01-06', 50]);
  store.update('missing', { focus: 'x' });
  assert.equal(store.size, 1);
});

// R1 and R2: the store follows the history stack, so a move frees what it makes unreachable and a live entry is never pushed out.
test('a replace move frees the handle it replaces', () => {
  const store = createHandleStore();
  const a = store.save(entryPlace);
  const b = store.replace(a, { ...entryPlace, chapter: 1 });
  assert.equal(store.read(a), undefined);
  assert.equal(store.read(b)!.chapter, 1);
  assert.equal(store.size, 1);
});

test('a new push frees the entries Forward could have reached, and keeps the ones below', () => {
  const store = createHandleStore();
  const base = store.save(entryPlace);
  const first = store.push(base, { ...entryPlace, day: '2025-01-06' });
  const second = store.push(base, { ...entryPlace, day: '2025-01-07' }); // Back to base happened, then another day
  assert.equal(store.read(first), undefined, 'the abandoned forward entry is gone');
  assert.equal(store.read(second)!.day, '2025-01-07');
  assert.notEqual(store.read(base), undefined);
  assert.equal(store.size, 2);
});

test('a long session of replace moves and day cycles never evicts an entry the history still holds', () => {
  const store = createHandleStore({ limit: 100 });
  const list = store.save(entryPlace);
  let current = store.push(list, { ...entryPlace, view: 'chapter' });
  for (let i = 0; i < 500; i++) {
    const day = store.push(current, { ...entryPlace, view: 'chapter', day: '2025-01-06' });
    assert.notEqual(store.read(day), undefined);
    current = store.replace(current, { ...entryPlace, view: 'chapter', chapter: i % 3 });
  }
  assert.notEqual(store.read(list), undefined, 'the entry below the chapter is still restorable');
  assert.notEqual(store.read(current), undefined);
  assert.ok(store.size <= 4, String(store.size));
});
