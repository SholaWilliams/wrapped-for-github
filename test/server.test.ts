import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { allowedHost, createApp } from '../src/server.ts';
import type { Engine } from '../src/server.ts';

const calls: string[] = [];
const day = (date: string) => ({
  contributionCalendarCount: date === '2024-02-29' ? 3 : 0,
  period: { start: date, end: date, calendar: { state: 'complete', throughDate: date }, records: { state: 'complete', throughDate: date } },
  calendar: { status: 'verified' }, activity: { totalRecords: 1 }, commits: [{ id: 'private-detail' }]
});
const fake = {
  allTime: () => ({ coverage: { runId: 2, runState: 'complete', cutoffUtc: '2025-01-01T00:00:00Z', discoveryVerified: true, activity: {} } }),
  years: () => [2024],
  year: (year: number) => { calls.push(`year ${year}`); return { year }; },
  month: (year: number, month: number) => { if (month > 12) throw new RangeError('Invalid month.'); return { year, month }; },
  day: (date: string) => { if (date === '2024-02-30') throw new RangeError('Invalid date.'); return day(date); },
  repository: (id: number) => (id === 7 ? { id } : null),
  repositories: () => ({ mostActive: [], longestHistory: [] }),
  compareYears: () => { throw new Error('boom'); },
  compositionAllTime: () => ({ rulesVersion: 2 }),
  compositionYear: (year: number) => ({ year }),
  compositionMonth: (year: number, month: number) => { if (month > 12) throw new RangeError('Invalid month.'); return { year, month }; },
  commitLines: (date: string) => { if (date === '2024-02-30') throw new RangeError('Invalid date.'); return [{ sha: 'x', date }]; },
  repositoryComposition: (id: number) => (id === 7 ? { repositoryId: id } : null)
} as unknown as Engine;

async function start(t: { after: (fn: () => void) => void }, engine: Engine | null, dist?: string) {
  const server = createApp(engine, { port: 0, log: false, ...(dist ? { dist } : {}) });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  // The app allowlists the port it was created with; recreate with the real port.
  server.close();
  const app = createApp(engine, { port, log: false, ...(dist ? { dist } : {}) });
  await new Promise<void>(done => app.listen(port, '127.0.0.1', done));
  t.after(() => app.close());
  const get = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${path}`, init);
  // Raw request: fetch() rewrites the Host header and normalises dot segments.
  const raw = (path: string, host = `127.0.0.1:${port}`) => new Promise<{ status: number; body: string }>((done, fail) =>
    request({ host: '127.0.0.1', port, path, headers: { host } }, res => {
      let body = '';
      res.on('data', chunk => (body += chunk)).on('end', () => done({ status: res.statusCode!, body }));
    }).on('error', fail).end());
  return Object.assign(get, { raw });
}

test('maps API routes to engine calls and projects calendar cells', async t => {
  const get = await start(t, fake);
  const snapshot = await (await get('/api/snapshot')).json();
  assert.deepEqual(snapshot, { runId: 2, runState: 'complete', cutoffUtc: '2025-01-01T00:00:00Z', discoveryVerified: true, timeZone: 'Africa/Lagos' });
  assert.deepEqual(await (await get('/api/years/2024')).json(), { year: 2024 });
  const response = await get('/api/calendar/2024');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  const cells = await response.json();
  assert.equal(cells.length, 366);
  assert.deepEqual(cells[59], {
    contributionCalendarCount: 3,
    period: { start: '2024-02-29', calendar: { state: 'complete' }, records: { state: 'complete' } },
    calendar: { status: 'verified' }, activity: { totalRecords: 1 }
  });
  assert.deepEqual(await (await get('/api/repositories/7')).json(), { id: 7 });
  assert.deepEqual(await (await get('/api/composition/all-time')).json(), { rulesVersion: 2 });
  assert.deepEqual(await (await get('/api/composition/years/2024')).json(), { year: 2024 });
  assert.deepEqual(await (await get('/api/composition/months/2024/02')).json(), { year: 2024, month: 2 });
  assert.deepEqual(await (await get('/api/composition/days/2024-02-29')).json(), [{ sha: 'x', date: '2024-02-29' }]);
  assert.deepEqual(await (await get('/api/composition/repositories/7')).json(), { repositoryId: 7 });
});

test('returns the documented error contract', async t => {
  const get = await start(t, fake);
  const cases: [string, number, string][] = [
    ['/api/days/2024-02-30', 400, 'INVALID_REQUEST'],
    ['/api/months/2024/13', 400, 'INVALID_REQUEST'],
    ['/api/years/24', 404, 'NOT_FOUND'],
    ['/api/calendar/2023', 404, 'NOT_FOUND'],
    ['/api/repositories/8', 404, 'NOT_FOUND'],
    ['/api/composition/days/2024-02-30', 400, 'INVALID_REQUEST'],
    ['/api/composition/months/2024/13', 400, 'INVALID_REQUEST'],
    ['/api/composition/repositories/8', 404, 'NOT_FOUND'],
    ['/api/unknown', 404, 'NOT_FOUND'],
    ['/api/compare/2023/2024', 500, 'INTERNAL']
  ];
  for (const [path, status, error] of cases) {
    const response = await get(path);
    assert.equal(response.status, status, path);
    assert.deepEqual(await response.json(), { error }, path);
  }
  const post = await get('/api/years', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal((await get.raw('/api/years', 'evil.example:4319')).status, 421);
  assert.equal((await get.raw('/api/years')).status, 200);
});

test('answers 503 when the history database is unavailable', async t => {
  const get = await start(t, null);
  const response = await get('/api/years');
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'HISTORY_UNAVAILABLE' });
});

test('serves the built app with CSP and refuses paths outside dist', async t => {
  const root = mkdtempSync(join(tmpdir(), 'wrapped-'));
  const dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(root, 'secret.txt'), 'outside');
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>t</title>');
  writeFileSync(join(dist, 'assets', 'app-1.js'), 'export {}');
  const get = await start(t, fake, dist);
  const page = await get('/story/2024');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy') ?? '', /connect-src 'self'/);
  const asset = await get('/assets/app-1.js');
  assert.match(asset.headers.get('cache-control') ?? '', /immutable/);
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%5c..%5csecret.txt']) {
    const response = await get.raw(path);
    assert.notEqual(response.body, 'outside', path);
  }
});

test('replace() swaps the engine, drops caches and raises the history version', async t => {
  const probe = createApp(fake, { port: 0, log: false });
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address() as AddressInfo;
  probe.close();
  const app = createApp(fake, { port, log: false });
  await new Promise<void>(done => app.listen(port, '127.0.0.1', done));
  t.after(() => app.close());
  const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
  const before = await get('/api/calendar/2024');
  assert.equal(before.headers.get('x-history-version'), '1');
  assert.equal((await before.json())[59].contributionCalendarCount, 3);
  const next = { ...fake, years: () => [2024, 2025], day: (date: string) => ({ ...day(date), contributionCalendarCount: 9 }) } as unknown as Engine;
  app.replace(next);
  const after = await get('/api/calendar/2024');
  assert.equal(after.headers.get('x-history-version'), '2');
  assert.equal((await after.json())[59].contributionCalendarCount, 9, 'calendar cache was dropped');
  assert.deepEqual(await (await get('/api/years')).json(), [2024, 2025]);
});

test('inside a codespace the server also answers its forwarded address, by exact Host match only', async t => {
  const codespace = { CODESPACES: 'true', CODESPACE_NAME: 'octo-space-x1', GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'app.github.dev' };
  const probe = createApp(fake, { port: 0, log: false });
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise(done => probe.close(done));
  const app = createApp(fake, { port, log: false, env: codespace });
  await new Promise<void>(done => app.listen(port, '127.0.0.1', done));
  t.after(() => app.close());
  const status = (headers: Record<string, string>) => new Promise<number>((done, fail) =>
    request({ host: '127.0.0.1', port, path: '/api/years', headers }, res => { res.resume(); done(res.statusCode!); }).on('error', fail).end());
  const forwarded = `octo-space-x1-${port}.app.github.dev`;

  assert.equal(await status({ host: forwarded }), 200);
  assert.equal(await status({ host: `127.0.0.1:${port}` }), 200);
  assert.equal(await status({ host: `evil-${port}.app.github.dev` }), 421);
  assert.equal(await status({ host: `${forwarded}.evil.example` }), 421);
  assert.equal(await status({ host: `${forwarded}:443` }), 421);
  assert.equal(await status({ host: `127.0.0.1:${port}`, 'x-forwarded-host': forwarded }), 200);
  assert.equal(await status({ host: 'evil.example', 'x-forwarded-host': forwarded }), 421);

  assert.equal(await status({ host: 'localhost:4320' }), 200, 'VS Code desktop may remap the port');
  assert.equal(await status({ host: 'localhost.evil.example:4320' }), 421);

  const { CODESPACES, ...outside } = codespace;
  assert.equal(CODESPACES, 'true');
  const local = allowedHost(4319, outside);
  assert.equal(local(`octo-space-x1-4319.app.github.dev`), false);
  assert.equal(local('localhost:4320'), false, 'outside a codespace only the server port is allowed');
  assert.equal(local('127.0.0.1:4319') && local('localhost:4319'), true);
  const named = 'octo-space-x1-4319.app.github.dev';
  for (const name of ['Bad.Name', 'a b', '', 'x'.repeat(101)]) {
    assert.equal(allowedHost(4319, { ...codespace, CODESPACE_NAME: name })(`${name}-4319.app.github.dev`), false, name);
  }
  for (const domain of ['localhost', '', 'app.github.dev/x', '.app.github.dev']) {
    assert.equal(allowedHost(4319, { ...codespace, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain })(`octo-space-x1-4319.${domain}`), false, domain);
  }
  const inside = allowedHost(4319, codespace);
  assert.equal(inside(named), true);
  for (const host of ['127.0.0.1:1', 'localhost:65535']) assert.equal(inside(host), true, host);
  for (const host of ['localhost', '127.0.0.1:123456', '127.0.0.2:4319', 'LOCALHOST:4319', 'evil.example:4319']) assert.equal(inside(host), false, host);
});
