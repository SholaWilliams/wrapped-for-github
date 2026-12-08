import assert from 'node:assert/strict';
import test from 'node:test';
import { exclusion, fileKey, languageOf } from '../src/composition/files.ts';
import { collectLines } from '../src/composition/lines.ts';
import { SourceError } from '../src/github.ts';
import { openStore } from '../src/store.ts';

test('file keys keep the extension or a known name and never a path', () => {
  assert.equal(fileKey('src/App.TSX'), '.tsx');
  assert.equal(fileKey('deploy/Dockerfile.prod'), 'Dockerfile');
  assert.equal(fileKey('Makefile'), 'Makefile');
  assert.equal(fileKey('client/secret-project/.gitignore'), '');
  assert.equal(fileKey('notes/README'), '');
  assert.equal(fileKey('weird/file.some/thing'), '');
  assert.deepEqual(languageOf('.tsx'), { language: 'TypeScript', type: 'programming' });
  assert.deepEqual(languageOf('.xaml'), { language: 'XAML', type: 'markup' });
  assert.deepEqual(languageOf('.zzz'), { language: 'Other', type: 'other' });
});

test('exclusion rules follow spec §4.3', () => {
  assert.equal(exclusion('web/package-lock.json', 9000), 'lockfile');
  assert.equal(exclusion('app/node_modules/react/index.js', 10), 'vendored');
  assert.equal(exclusion('packages/Newtonsoft.Json.12.0.3/lib/net45/Newtonsoft.Json.xml', 10), 'vendored');
  assert.equal(exclusion('packages/web-app/src/index.ts', 10), null, 'JavaScript monorepo packages stay counted');
  assert.equal(exclusion('Api/wwwroot/lib/jquery/jquery.js', 10), 'vendored');
  assert.equal(exclusion('Api/bin/Debug/app.dll.config', 10), 'build_output');
  assert.equal(exclusion('Forms/Main.Designer.cs', 10), 'generated');
  assert.equal(exclusion('Migrations/AppDbContextModelSnapshot.cs', 10), 'generated');
  assert.equal(exclusion('assets/site.min.css', 10), 'generated');
  assert.equal(exclusion('data/export.csv', 1), 'data');
  assert.equal(exclusion('db/seed.sql', 6000), 'data');
  assert.equal(exclusion('db/schema.sql', 40), null);
  assert.equal(exclusion('src/Services/OrderService.cs', 40), null);
});

const ACCOUNT = 7;

function fixture(t: { after: (fn: () => void) => void }) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  db.exec(`
    INSERT INTO contributors(id,login,kind) VALUES (${ACCOUNT},'me','User'),(8,'other','User');
    INSERT INTO accounts VALUES (${ACCOUNT},'2020-01-01T00:00:00Z');
    INSERT INTO sync_runs VALUES (1,${ACCOUNT},'2025-01-01T00:00:00Z','2025-01-01T00:01:00Z','complete');
    INSERT INTO repositories VALUES
      (1,'r1',${ACCOUNT},'me/current','PRIVATE','User','main',0,0,'2020-01-01','2025-01-01',NULL),
      (2,'r2',${ACCOUNT},'me/old-name','PRIVATE','User','main',0,0,'2020-01-01','2025-01-01',NULL);
    INSERT INTO run_repositories VALUES (1,1);
    INSERT INTO commits VALUES
      ('a1',${ACCOUNT},${ACCOUNT},'2024-01-01T10:00:00Z','2024-01-01T10:00:00Z','2024-01-01'),
      ('b2',${ACCOUNT},${ACCOUNT},'2024-01-02T10:00:00Z','2024-01-02T10:00:00Z','2024-01-02'),
      ('c3',${ACCOUNT},${ACCOUNT},'2024-01-03T10:00:00Z','2024-01-03T10:00:00Z','2024-01-03'),
      ('d4',${ACCOUNT},${ACCOUNT},'2024-01-04T10:00:00Z','2024-01-04T10:00:00Z','2024-01-04'),
      ('e5',${ACCOUNT},${ACCOUNT},'2024-01-05T10:00:00Z','2024-01-05T10:00:00Z','2024-01-05'),
      ('f6',8,8,'2024-01-06T10:00:00Z','2024-01-06T10:00:00Z','2024-01-06'),
      ('g7',8,8,'2024-01-07T10:00:00Z','2024-01-07T10:00:00Z','2024-01-07');
    INSERT INTO repository_commits VALUES (1,'a1'),(2,'b2'),(1,'b2'),(1,'c3'),(1,'d4'),(1,'e5'),(1,'f6'),(1,'g7');
    INSERT INTO coauthor_repository_commits VALUES (${ACCOUNT},1,'g7');
  `);
  return db;
}

const file = (filename: string, additions: number, deletions: number) => ({ filename, status: 'modified', additions, deletions, patch: '@@ secret code @@' });

function fakeApi() {
  const calls: string[] = [];
  let transportFailures = 1;
  const pages: Record<string, { body: unknown; next: string | null }> = {
    'repos/me/current/commits/a1': { body: { sha: 'a1', stats: { additions: 13, deletions: 2 }, parents: [{}],
      files: [file('src/App.tsx', 10, 2), file('package-lock.json', 1, 0)] }, next: 'repos/me/current/commits/a1?page=2' },
    'repos/me/current/commits/a1?page=2': { body: { sha: 'a1', stats: { additions: 13, deletions: 2 }, parents: [{}],
      files: [file('Views/Main.xaml', 2, 0)] }, next: null },
    'repos/me/old-name/commits/b2': { body: { sha: 'b2', stats: { additions: 4, deletions: 0 }, parents: [{}, {}],
      files: [file('src/Program.cs', 4, 0)] }, next: null },
    'repos/me/current/commits/d4': { body: { sha: 'd4', stats: { additions: 5000, deletions: 0 }, parents: [{}],
      files: [file('src/a.cs', 1, 0)] }, next: null },
    'repos/me/current/commits/g7': { body: { sha: 'g7', stats: { additions: 1, deletions: 1 }, parents: [{}],
      files: [file('lib/main.dart', 1, 1)] }, next: null }
  };
  const rest = async <T,>(endpoint: string) => {
    calls.push(endpoint);
    if (endpoint === 'repos/me/current/commits/e5' && transportFailures-- > 0) throw new SourceError('GH_TRANSPORT');
    if (endpoint === 'repos/me/current/commits/e5') return { body: { sha: 'e5', stats: { additions: 1, deletions: 0 }, parents: [{}], files: [file('x.py', 1, 0)] } as T, next: null };
    const page = pages[endpoint];
    if (!page) throw new SourceError('HTTP_404');
    return page as { body: T; next: string | null };
  };
  return { rest, calls };
}

test('line pass stores classified counts, falls back across repositories and records every outcome', async t => {
  const db = fixture(t);
  const api = fakeApi();
  const result = await collectLines(db, ACCOUNT, Infinity, api);
  assert.equal(result.processed, 6, 'five authored commits and one co-author credit; f6 is not the account\'s');
  const rows = Object.fromEntries((db.prepare('SELECT sha,repository_id,status,error_code,attempts,additions,files,parents FROM commit_line_stats').all() as
    { sha: string; repository_id: number; status: string; error_code: string | null }[]).map(row => [row.sha, { ...row }]));
  assert.deepEqual(rows.a1, { sha: 'a1', repository_id: 1, status: 'VERIFIED', error_code: null, attempts: 1, additions: 13, files: 3, parents: 1 });
  assert.equal(rows.b2.repository_id, 2, 'b2 is readable only through its second repository');
  assert.ok(api.calls.indexOf('repos/me/current/commits/b2') < api.calls.indexOf('repos/me/old-name/commits/b2'),
    'the latest-run repository is tried first');
  assert.equal(rows.c3.status, 'UNAVAILABLE');
  assert.equal(rows.c3.error_code, 'HTTP_404');
  assert.equal(rows.d4.status, 'PARTIAL');
  assert.equal(rows.d4.error_code, 'STATS_MISMATCH');
  assert.equal(rows.e5.status, 'PARTIAL');
  assert.equal(rows.e5.error_code, 'GH_TRANSPORT');
  assert.equal(rows.g7.status, 'VERIFIED');
  assert.equal(rows.f6, undefined);

  const files = db.prepare('SELECT file_key,exclusion,additions FROM commit_file_lines WHERE sha=? ORDER BY file_index').all('a1');
  assert.deepEqual(files.map(f => ({ ...f })), [
    { file_key: '.tsx', exclusion: null, additions: 10 },
    { file_key: '.json', exclusion: 'lockfile', additions: 1 },
    { file_key: '.xaml', exclusion: null, additions: 2 }
  ]);

  // Privacy: nothing stored in the new tables carries a path or code.
  const stored = JSON.stringify([...db.prepare('SELECT * FROM commit_file_lines').all(), ...db.prepare('SELECT * FROM commit_line_stats').all()]);
  assert.doesNotMatch(stored, /[\\/]|secret|App\.tsx/);

  // Rerun: only the transient failure is retried; final rows are never fetched again.
  const before = api.calls.length;
  const again = await collectLines(db, ACCOUNT, Infinity, api);
  assert.equal(again.processed, 1, 'only e5 (transport) retries; a stats mismatch is final');
  assert.deepEqual(api.calls.slice(before), ['repos/me/current/commits/e5']);
  const e5 = db.prepare('SELECT status,attempts FROM commit_line_stats WHERE sha=?').get('e5');
  assert.deepEqual({ ...e5 }, { status: 'VERIFIED', attempts: 2 });
  assert.equal((await collectLines(db, ACCOUNT, Infinity, api)).processed, 0, 'nothing left to retry');
});

test('a transient PARTIAL stops after three attempts', async t => {
  const db = fixture(t);
  const rest = async () => { throw new SourceError('HTTP_502'); };
  for (let run = 0; run < 4; run++) await collectLines(db, ACCOUNT, Infinity, { rest });
  const attempts = db.prepare("SELECT max(attempts) AS n FROM commit_line_stats WHERE status='PARTIAL'").get() as { n: number };
  assert.equal(attempts.n, 3);
});

test('a rate-limit deferral writes nothing and stops the invocation', async t => {
  const db = fixture(t);
  const rest = async () => { throw new SourceError('RATE_LIMIT_DEFERRED'); };
  const result = await collectLines(db, ACCOUNT, Infinity, { rest });
  assert.equal(result.deferred, true);
  assert.equal(result.processed, 0);
  assert.equal((db.prepare('SELECT count(*) AS n FROM commit_line_stats').get() as { n: number }).n, 0);
});

test('the request budget limits an invocation', async t => {
  const db = fixture(t);
  const result = await collectLines(db, ACCOUNT, 1, fakeApi());
  assert.ok(result.requests <= 1 + 5, 'at most one request per concurrent worker beyond the budget');
  assert.ok(result.pending > 0);
});
