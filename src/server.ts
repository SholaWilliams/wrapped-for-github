import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { openAnalytics } from './analytics/index.ts';
import { databaseFile, timeZone } from './store.ts';
import type { Analytics } from './analytics/index.ts';

// Read-only local API over the existing Analytics engine. Contract: reports/frontend-data-contract.md.
export type Engine = Pick<Analytics,
  'allTime' | 'years' | 'year' | 'month' | 'day' | 'repository' | 'repositories' | 'compareYears' |
  'compositionAllTime' | 'compositionYear' | 'compositionMonth' | 'commitLines' | 'repositoryComposition'>;

const json = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const csp = "default-src 'self'; img-src 'self' data: blob:; font-src 'self'; style-src 'self'; script-src 'self'; " +
  "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}
const notFound = () => new HttpError(404, 'NOT_FOUND');

function yearDates(year: number) {
  const dates: string[] = [];
  for (let t = Date.UTC(year, 0, 1); t <= Date.UTC(year, 11, 31); t += 86_400_000) dates.push(new Date(t).toISOString().slice(0, 10));
  return dates;
}

// ponytail: per-day projection of day(); replace with an engine accessor if gap G1 is approved.
function calendarCells(engine: Engine, year: number) {
  return yearDates(year).map(date => {
    const day = engine.day(date);
    return {
      contributionCalendarCount: day.contributionCalendarCount,
      period: { start: day.period.start, calendar: { state: day.period.calendar.state }, records: { state: day.period.records.state } },
      calendar: { status: day.calendar.status },
      activity: { totalRecords: day.activity.totalRecords }
    };
  });
}

/** Host headers the server answers (DNS-rebinding guard). Inside a GitHub Codespace it also answers the codespace's own
 *  forwarded address (exact match; the port stays private to the codespace owner) and loopback on any port, because
 *  VS Code desktop and `gh codespace ports forward` may map the port to another local one. Rebinding needs a host name
 *  the attacker controls, so loopback names stay safe. */
export function allowedHost(port: number, env: Record<string, string | undefined> = process.env) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const name = env.CODESPACE_NAME ?? '';
  const domain = env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? '';
  const codespace = env.CODESPACES === 'true';
  if (codespace && /^[a-z0-9-]{1,100}$/.test(name) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
    hosts.add(`${name}-${port}.${domain}`);
  }
  return (host: string) => hosts.has(host) || (codespace && /^(127\.0\.0\.1|localhost):\d{1,5}$/.test(host));
}

export function createApp(engine: Engine | null,
  { port = 4319, dist = resolve('dist'), log = true, env = process.env as Record<string, string | undefined> } = {}) {
  const calendars = new Map<number, unknown>();
  let allTime: ReturnType<Engine['allTime']> | undefined;
  /** Rises each time the engine is replaced. Clients that see it change reload, so one page never mixes two snapshots. */
  let version = 1;
  const all = (e: Engine) => (allTime ??= e.allTime());
  const calendar = (e: Engine, year: number) => {
    if (!e.years().includes(year)) throw notFound();
    if (!calendars.has(year)) calendars.set(year, calendarCells(e, year));
    return calendars.get(year);
  };
  const routes: [string, RegExp, (e: Engine, m: RegExpExecArray) => unknown][] = [
    ['/api/snapshot', /^\/api\/snapshot$/, e => {
      const { runId, runState, cutoffUtc, discoveryVerified } = all(e).coverage;
      return { runId, runState, cutoffUtc, discoveryVerified, timeZone: timeZone() };
    }],
    ['/api/years', /^\/api\/years$/, e => e.years()],
    ['/api/all-time', /^\/api\/all-time$/, e => all(e)],
    ['/api/years/:year', /^\/api\/years\/(\d{4})$/, (e, m) => e.year(Number(m[1]))],
    ['/api/months/:year/:month', /^\/api\/months\/(\d{4})\/(\d{2})$/, (e, m) => e.month(Number(m[1]), Number(m[2]))],
    ['/api/days/:date', /^\/api\/days\/(\d{4}-\d{2}-\d{2})$/, (e, m) => e.day(m[1])],
    ['/api/calendar/:year', /^\/api\/calendar\/(\d{4})$/, (e, m) => calendar(e, Number(m[1]))],
    ['/api/repositories', /^\/api\/repositories$/, e => e.repositories()],
    ['/api/repositories/:id', /^\/api\/repositories\/([1-9]\d{0,15})$/, (e, m) => e.repository(Number(m[1])) ?? (() => { throw notFound(); })()],
    ['/api/composition/all-time', /^\/api\/composition\/all-time$/, e => e.compositionAllTime()],
    ['/api/composition/years/:year', /^\/api\/composition\/years\/(\d{4})$/, (e, m) => e.compositionYear(Number(m[1]))],
    ['/api/composition/months/:year/:month', /^\/api\/composition\/months\/(\d{4})\/(\d{2})$/, (e, m) => e.compositionMonth(Number(m[1]), Number(m[2]))],
    ['/api/composition/days/:date', /^\/api\/composition\/days\/(\d{4}-\d{2}-\d{2})$/, (e, m) => e.commitLines(m[1])],
    ['/api/composition/repositories/:id', /^\/api\/composition\/repositories\/([1-9]\d{0,15})$/, (e, m) => e.repositoryComposition(Number(m[1])) ?? (() => { throw notFound(); })()],
    ['/api/compare/:a/:b', /^\/api\/compare\/(\d{4})\/(\d{4})$/, (e, m) => e.compareYears(Number(m[1]), Number(m[2]))]
  ];
  const allowed = allowedHost(port, env);

  function send(res: ServerResponse, status: number, body: unknown, head: boolean) {
    const text = JSON.stringify(body);
    res.writeHead(status, { ...json, 'Content-Length': Buffer.byteLength(text), 'X-History-Version': String(version) });
    res.end(head ? undefined : text);
  }

  function serveStatic(path: string, res: ServerResponse, head: boolean) {
    if (!existsSync(join(dist, 'index.html'))) throw notFound();
    let file = resolve(dist, '.' + path);
    if (file !== dist && !file.startsWith(dist + sep)) throw notFound();
    const asset = existsSync(file) && statSync(file).isFile();
    if (!asset) file = join(dist, 'index.html');
    const html = extname(file) === '.html';
    const body = readFileSync(file);
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': body.length,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Cache-Control': path.startsWith('/assets/') && asset ? 'public, max-age=31536000, immutable' : 'no-store',
      ...(html ? { 'Content-Security-Policy': csp } : {})
    });
    res.end(head ? undefined : body);
  }

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const started = performance.now();
    let pattern = 'static';
    let status = 200;
    const head = req.method === 'HEAD';
    try {
      if (!allowed(req.headers.host ?? '')) throw new HttpError(421, 'MISDIRECTED_REQUEST');
      if (req.method !== 'GET' && !head) throw new HttpError(405, 'METHOD_NOT_ALLOWED');
      let path: string;
      try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname); } catch { throw new HttpError(400, 'INVALID_REQUEST'); }
      if (path.includes('..')) throw new HttpError(400, 'INVALID_REQUEST');
      if (path === '/api' || path.startsWith('/api/')) {
        pattern = '/api/*';
        const route = routes.find(([, regex]) => regex.test(path));
        if (!route) throw notFound();
        pattern = route[0];
        if (!engine) throw new HttpError(503, 'HISTORY_UNAVAILABLE');
        send(res, 200, route[2](engine, route[1].exec(path)!), head);
      } else serveStatic(path, res, head);
    } catch (error) {
      const known = error instanceof HttpError ? error : error instanceof RangeError ? new HttpError(400, 'INVALID_REQUEST') : null;
      status = known?.status ?? 500;
      if (pattern === 'static' && status === 404) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end(head ? undefined : 'Not found'); }
      else send(res, status, { error: known?.message ?? 'INTERNAL' }, head);
    } finally {
      // Logs the route pattern only: no dates, IDs or repository names.
      if (log) console.log(`${req.method} ${pattern} ${res.statusCode || status} ${Math.round(performance.now() - started)}ms`);
    }
  });
  /** Fills the calendar cache one year per event-loop turn, so early requests are not blocked for about 2 s. */
  const warm = (years = engine?.years() ?? []) => {
    const year = years.shift();
    const current = engine;
    // A replace() during warm-up starts its own warm-up; this chain stops.
    if (current && year !== undefined) setImmediate(() => { if (current === engine) { calendar(current, year); warm(years); } });
  };
  /** Swaps in a freshly loaded engine and drops every cache built from the old one (gap G6). */
  const replace = (next: Engine) => {
    engine = next;
    calendars.clear();
    allTime = undefined;
    version++;
    warm();
  };
  return Object.assign(server, { warm, replace });
}

/** Database and WAL modification times. A sync changes them; reading the database does not. */
const databaseFiles = [databaseFile, new URL('history.sqlite-wal', databaseFile)];
const marker = () => databaseFiles.map(file => { try { return statSync(file).mtimeMs; } catch { return 0; } }).join();

if (import.meta.main) {
  const index = process.argv.indexOf('--port');
  const port = index > -1 ? Number(process.argv[index + 1]) : 4319;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid --port.');
  let engine: Engine | null = null;
  try { engine = openAnalytics(); } catch { console.error('History database could not be opened. /api/* returns 503.'); }
  const server = createApp(engine, { port });
  server.listen(port, '127.0.0.1', () => {
    console.log(`GitHub Wrapped: http://127.0.0.1:${port}`);
    server.warm();
  });
  // Re-open the history after a sync: reload once the files changed and then stayed unchanged for one interval,
  // so a running sync does not trigger a reload on every write. ponytail: polling; a sync-finished signal if 30 s is too slow.
  let loaded = marker();
  let seen = loaded;
  setInterval(() => {
    const now = marker();
    if (now !== seen) { seen = now; return; }
    if (now === loaded) return;
    loaded = now;
    try { server.replace(openAnalytics()); console.log('History reloaded after a database change.'); }
    catch { console.error('History reload failed. The server keeps the loaded history.'); }
  }, 30_000).unref();
}
