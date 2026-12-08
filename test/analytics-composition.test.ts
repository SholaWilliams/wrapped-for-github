import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Analytics } from '../src/analytics/index.ts';
import {
  BULK_FILES, BULK_LINES, LARGE_FILE_LINES, buildContext, commitLines, composition, emptyCompositionData, repositoryComposition
} from '../src/analytics/composition.ts';
import type { CompositionData, FileRow, LineRow, ScopeCommit } from '../src/analytics/composition.ts';
import { lagosDate, openStore } from '../src/store.ts';

const line = (sha: string, over: Partial<LineRow> = {}): LineRow =>
  ({ sha, repositoryId: 1, status: 'VERIFIED', errorCode: null, additions: 10, deletions: 0, parents: 1, ...over });
const file = (sha: string, fileKey: string, additions: number, over: Partial<FileRow> = {}): FileRow =>
  ({ sha, fileKey, exclusion: null, fileStatus: 'modified', additions, deletions: 0, ...over });
const scope = (sha: string, date = '2024-05-01', repositoryIds = [1]): ScopeCommit => ({ sha, repositoryIds, date });
const data = (over: Partial<CompositionData>): CompositionData =>
  ({ ...emptyCompositionData(), linesAvailable: true, snapshotsAvailable: true, ...over });
const year = { start: '2024-01-01', end: '2024-12-31' };

test('applies every exclusion reason and counts the rest by language', () => {
  const files = [
    file('a', '.cs', 10), file('a', '.lock', 5, { exclusion: 'lockfile' }), file('a', '.log', 7), file('a', '.12', 3),
    file('a', '.ts', LARGE_FILE_LINES + 1, { fileStatus: 'added' }), file('a', '.ts', LARGE_FILE_LINES, { fileStatus: 'added' })
  ];
  const total = files.reduce((n, f) => n + f.additions, 0);
  const c = composition(buildContext(data({ lines: [line('a', { additions: total + 4 })], files })), [scope('a')], [], year);
  assert.deepEqual(c.excluded, { lockfile: 5, vendored: 0, build_output: 0, generated: 0, data: 10, bulk_import: 0, large_added_file: LARGE_FILE_LINES + 1 });
  assert.deepEqual(c.lines, { added: 10 + LARGE_FILE_LINES, deleted: 0, changed: 10 + LARGE_FILE_LINES });
  assert.equal(c.unattributed, 4);
  assert.deepEqual(c.languages.map(l => [l.language, l.changed]), [['TypeScript', LARGE_FILE_LINES], ['C#', 10]]);
  assert.equal(c.languages[0].share, LARGE_FILE_LINES / (LARGE_FILE_LINES + 10));
  assert.equal(c.status, 'verified');
});

test('detects bulk imports by file count and by lines and moves unattributed lines into them', () => {
  const many = Array.from({ length: BULK_FILES }, () => file('n', '.cs', 1, { fileStatus: 'added' }));
  const big = [file('l', '.cs', BULK_LINES / 2), file('l', '.cs', BULK_LINES / 2)];
  const small = [file('s', '.cs', BULK_LINES - 1)];
  const lines = [line('n', { additions: BULK_FILES + 6 }), line('l', { additions: BULK_LINES + 9 }), line('s', { additions: BULK_LINES - 1 + 8 })];
  const c = composition(buildContext(data({ lines, files: [...many, ...big, ...small] })), [scope('n'), scope('l'), scope('s')], [], year);
  assert.equal(c.commits.bulkImports, 2);
  assert.equal(c.excluded.bulk_import, BULK_FILES + 6 + BULK_LINES + 9);
  assert.deepEqual(c.lines, { added: BULK_LINES - 1, deleted: 0, changed: BULK_LINES - 1 });
  assert.equal(c.unattributed, 8);
  assert.equal(c.commits.inScope, 3);
});

test('leaves merges out and keeps co-authored lines separate', () => {
  const lines = [line('m', { parents: 2 }), line('p'), line('co')];
  const files = [file('m', '.cs', 10), file('p', '.cs', 10), file('co', '.py', 6)];
  const c = composition(buildContext(data({ lines, files })), [scope('m'), scope('p')], [scope('co'), scope('m')], year);
  assert.equal(c.commits.merges, 1);
  assert.equal(c.commits.inScope, 1);
  assert.equal(c.lines.changed, 10);
  assert.deepEqual(c.coauthored, { commits: 1, changed: 6 });
});

test('derives status from VERIFIED, PARTIAL, UNAVAILABLE and missing rows', () => {
  const lines = [line('v'), line('p', { status: 'PARTIAL', errorCode: 'STATS_MISMATCH', additions: 20 }),
    line('u', { status: 'UNAVAILABLE', additions: null, deletions: null, parents: null })];
  const files = [file('v', '.cs', 10), file('p', '.cs', 5), file('u', '.cs', 99)];
  const ctx = buildContext(data({ lines, files }));
  const all = composition(ctx, ['v', 'p', 'u', 'x'].map(s => scope(s)), [], year);
  assert.equal(all.status, 'partial');
  assert.deepEqual(all.commits, { inScope: 4, measured: 1, partial: 1, unavailable: 1, missing: 1, merges: 0, bulkImports: 0 });
  assert.equal(all.lines.changed, 15);
  assert.equal(all.unattributed, 15);
  assert.equal(composition(ctx, [scope('v')], [], year).status, 'verified');
  assert.equal(composition(ctx, [scope('u'), scope('x')], [], year).status, 'unavailable');
  assert.equal(composition(ctx, [], [], year).status, 'verified');
  assert.equal(composition(buildContext(emptyCompositionData()), [scope('v')], [], year).status, 'unavailable');
  assert.deepEqual(commitLines(ctx, ['v', 'p', 'u', 'x']).map(c => [c.status, c.counted]),
    [['verified', 10], ['partial', 5], ['unavailable', null], ['missing', null]]);
});

test('commitLines names the main programming language and flags merges and bulk imports', () => {
  const lines = [line('a'), line('m', { parents: 2 }), line('d')];
  const files = [file('a', '.md', 50), file('a', '.cs', 5), file('d', '.md', 3)];
  const [a, m, d] = commitLines(buildContext(data({ lines, files })), ['a', 'm', 'd']);
  assert.deepEqual([a.language, a.counted, a.added], ['C#', 55, 10]);
  assert.equal(m.merge, true);
  assert.equal(d.language, 'Markdown');
});

const snapshotData = (): CompositionData => data({
  lines: [line('a'), line('b'), line('c', { repositoryId: null })],
  files: [file('a', '.ts', 10), file('b', '.ts', 20), file('c', '.ts', 5)],
  snapshots: [
    { repositoryId: 1, year: 2023, status: 'VERIFIED' }, { repositoryId: 1, year: 2024, status: 'VERIFIED' },
    { repositoryId: 1, year: 2025, status: 'PARTIAL' }, { repositoryId: 2, year: 2024, status: 'VERIFIED' },
    { repositoryId: 3, year: 2023, status: 'VERIFIED' }, { repositoryId: 3, year: 2024, status: 'VERIFIED' }
  ],
  frameworks: [
    { repositoryId: 1, year: 2023, frameworkId: 'react', versionSpec: '^17.0.2' },
    { repositoryId: 1, year: 2024, frameworkId: 'react', versionSpec: '^18.2.0' },
    { repositoryId: 1, year: 2024, frameworkId: 'react', versionSpec: '' },
    { repositoryId: 1, year: 2025, frameworkId: 'react', versionSpec: '^18.3.0' },
    { repositoryId: 2, year: 2024, frameworkId: 'react', versionSpec: '^18.0.0' },
    { repositoryId: 3, year: 2023, frameworkId: 'xamarin-forms', versionSpec: '5.0' },
    { repositoryId: 3, year: 2024, frameworkId: 'maui', versionSpec: '' }
  ],
  runtimes: [
    { repositoryId: 1, year: 2023, runtime: 'netfx:v4.8' }, { repositoryId: 1, year: 2024, runtime: 'tfm:net8.0' },
    { repositoryId: 1, year: 2025, runtime: 'tfm:net8.0' }, { repositoryId: 2, year: 2024, runtime: 'tfm:net8.0' }
  ]
});

test('computes framework exposure per repository-year with versions and coverage', () => {
  const ctx = buildContext(snapshotData());
  const c = composition(ctx, [scope('a', '2023-03-01'), scope('b', '2024-03-01'), scope('c', '2024-04-01', [2])], [], null);
  const react = c.frameworks.find(f => f.id === 'react')!;
  assert.deepEqual([react.repositoryIds, react.commits, react.changed, react.firstYear, react.lastYear],
    [[1, 2], 3, 35, 2023, 2024]);
  assert.deepEqual(react.versions, ['^17.0.2', '^18.0.0', '^18.2.0']);
  assert.deepEqual(c.frameworkCoverage, { status: 'verified', snapshots: 3, scoped: 3 });
  const net8 = c.runtimes.find(r => r.runtime === '.NET 8')!;
  assert.deepEqual([net8.repositoryIds, net8.firstYear, net8.lastYear], [[1, 2], 2024, 2024]);
  assert.ok(c.runtimes.some(r => r.runtime === '.NET Framework 4.8' && r.firstYear === 2023));
  const later = composition(ctx, [scope('a', '2025-01-01')], [], null);
  assert.equal(later.frameworkCoverage.status, 'partial');
  assert.equal(composition(ctx, [scope('a', '2022-01-01')], [], null).frameworkCoverage.status, 'unavailable');
});

test('emits runtime, framework and Xamarin to MAUI upgrades, filtered by range year', () => {
  const ctx = buildContext(snapshotData());
  const commits = [scope('a', '2024-03-01'), scope('c', '2024-04-01', [3])];
  const c = composition(ctx, commits, [], year);
  assert.deepEqual(c.upgrades, [
    { repositoryId: 1, year: 2024, kind: 'framework', from: 'React 17', to: 'React 18' },
    { repositoryId: 1, year: 2024, kind: 'runtime', from: '.NET Framework 4.8', to: '.NET 8' },
    { repositoryId: 3, year: 2024, kind: 'framework', from: 'Xamarin.Forms', to: '.NET MAUI' }
  ].sort((x, y) => x.repositoryId - y.repositoryId || (x.kind < y.kind ? -1 : 1)));
  assert.equal(composition(ctx, commits, [], { start: '2025-01-01', end: '2025-12-31' }).upgrades.length, 0);
  assert.equal(composition(ctx, commits, [], null).upgrades.length, 3);
});

test('builds repository composition by year and uses the stored repository for a commit', () => {
  const ctx = buildContext(snapshotData());
  const commits = [scope('a', '2023-03-01'), scope('b', '2024-03-01'), scope('c', '2024-04-01', [2])];
  const r = repositoryComposition(ctx, 1, commits, []);
  assert.equal(r.total.commits.inScope, 2);
  assert.deepEqual(r.byYear.map(y => [y.year, y.composition.lines.changed]), [[2023, 10], [2024, 20]]);
  assert.deepEqual(r.snapshots.map(s => [s.year, s.status]), [[2023, 'verified'], [2024, 'verified'], [2025, 'partial']]);
  assert.deepEqual(r.snapshots[1].frameworks, [{ id: 'react', name: 'React', versions: ['^18.2.0'] }]);
  assert.deepEqual(r.snapshots[1].runtimes, ['.NET 8']);
  // 'c' has repository_id null in its row, so the first repositoryId (2) applies.
  assert.equal(repositoryComposition(ctx, 2, commits, []).total.commits.inScope, 1);
});

function fixture(t: { after: (fn: () => void) => void }, withTables: boolean) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const cutoff = '2025-03-03T23:15:00.000Z';
  db.exec(`
    INSERT INTO contributors(id,login,kind) VALUES (1,'account','User'),(2,'other','User');
    INSERT INTO accounts VALUES (1,'2023-01-01T00:00:00Z');
    INSERT INTO sync_runs VALUES (1,1,'${cutoff}','2025-03-03T23:16:00.000Z','complete');
    INSERT INTO repositories VALUES (10,'r10',1,'account/first','PRIVATE','User','main',0,0,'2023-01-01','2025-01-01',NULL);
    INSERT INTO run_repositories VALUES (1,10);
  `);
  const add = (sha: string, author: number, authored: string) => {
    db.prepare('INSERT INTO commits VALUES (?,?,?,?,?,?)').run(sha, author, author, authored, authored, lagosDate(authored));
    db.prepare('INSERT INTO repository_commits VALUES (?,?)').run(10, sha);
  };
  add('one', 1, '2024-02-01T10:00:00Z');
  add('two', 1, '2024-02-01T11:00:00Z');
  if (withTables) {
    const stats = db.prepare("INSERT INTO commit_line_stats VALUES (?,?,?,NULL,1,?,?,?,1,1,'2025-03-04T00:00:00Z')");
    stats.run('one', 10, 'VERIFIED', 12, 3, 1);
    db.prepare("INSERT INTO commit_file_lines VALUES ('one',0,'.cs',NULL,'modified',10,3)").run();
    db.prepare("INSERT INTO repository_snapshots VALUES (10,2024,'one','VERIFIED',NULL,1,1,1,0,1,'2025-03-04T00:00:00Z')").run();
    db.prepare("INSERT INTO snapshot_frameworks VALUES (10,2024,'react','npm','^18.0.0')").run();
  }
  return db;
}

test('Analytics loads composition from the store', t => {
  const analytics = new Analytics(fixture(t, true));
  const c = analytics.compositionYear(2024);
  assert.equal(c.status, 'partial');
  assert.deepEqual(c.commits, { inScope: 2, measured: 1, partial: 0, unavailable: 0, missing: 1, merges: 0, bulkImports: 0 });
  assert.deepEqual(c.lines, { added: 10, deleted: 3, changed: 13 });
  assert.equal(c.unattributed, 2);
  assert.deepEqual(c.frameworks.map(f => [f.id, f.commits, f.repositoryIds]), [['react', 2, [10]]]);
  assert.equal(analytics.compositionAllTime().commits.inScope, 2);
  assert.equal(analytics.compositionMonth(2024, 3).commits.inScope, 0);
  assert.deepEqual(analytics.commitLines('2024-02-01').map(l => l.status), ['verified', 'missing']);
  assert.equal(analytics.repositoryComposition(10)!.byYear.length, 1);
  assert.equal(analytics.repositoryComposition(99), null);
  assert.throws(() => analytics.compositionMonth(2024, 13), RangeError);
  assert.throws(() => analytics.commitLines('2024-02-30'), RangeError);
});

test('an older schema without composition tables is unavailable', t => {
  const db = fixture(t, false);
  db.exec('DROP TABLE snapshot_runtimes; DROP TABLE snapshot_frameworks; DROP TABLE repository_snapshots; DROP TABLE commit_file_lines; DROP TABLE commit_line_stats;');
  const analytics = new Analytics(db as DatabaseSync);
  const c = analytics.compositionYear(2024);
  assert.equal(c.status, 'unavailable');
  assert.equal(c.commits.inScope, 2);
  assert.equal(c.commits.missing, 2);
  assert.equal(c.frameworkCoverage.status, 'unavailable');
});
