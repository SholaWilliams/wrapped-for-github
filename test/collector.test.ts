import assert from 'node:assert/strict';
import test from 'node:test';
import { Collector, startRun } from '../src/collector.ts';
import { nextPage, parseResponse, SourceError } from '../src/github.ts';
import { lagosDate, openStore } from '../src/store.ts';
import { manifest } from '../src/manifest.ts';

const user = { id: 1, node_id: 'u1', login: 'fixture', type: 'User', created_at: '2025-01-01T00:00:00Z' };
const repo = { id: 10, node_id: 'r10', owner: user, full_name: 'fixture/private', visibility: 'private',
  default_branch: 'main', archived: false, fork: false, created_at: user.created_at, updated_at: user.created_at, pushed_at: null };
const item = { id: 20, node_id: 'pr20', number: 1, user, title: 'Fixture', state: 'closed',
  created_at: '2025-12-31T23:30:00Z', updated_at: '2025-12-31T23:30:00Z', closed_at: null };

test('HTTP headers, pagination boundaries and WAT date', () => {
  const response = parseResponse('HTTP/2.0 200 OK\r\nLink: <https://api.github.com/user/repos?page=2>; rel="next"\r\n\r\n[]');
  assert.equal(response.status, 200);
  assert.equal(response.body, '[]');
  assert.equal(nextPage(response.headers.link), 'user/repos?page=2');
  assert.throws(() => nextPage('<https://example.com/path>; rel="next"'), /UNEXPECTED_PAGE_HOST/);
  assert.equal(lagosDate(item.created_at), '2026-01-01');
});

test('checkpoint resume, retries, cross-ref deduplication and repeat sync', async () => {
  const db = openStore(':memory:');
  let failLanguages = true;
  let reviewIdentityKnown = false;
  let histories = 0;
  const requests: string[] = [];
  const api = {
    async rest<T>(url: string) {
      requests.push(url);
      let body: unknown = [];
      let next: string | null = null;
      if (url.startsWith('user/repos')) {
        body = [repo];
        if (!url.includes('page=2')) next = 'user/repos?page=2';
      } else if (url.startsWith('search/')) body = { total_count: 0, incomplete_results: false, items: [] };
      else if (url.includes('/branches')) body = [{ commit: { sha: 'head1' } }, { commit: { sha: 'head2' } }];
      else if (url.includes('/commits')) {
        histories++;
        body = [{ sha: 'same-commit', author: user, committer: user,
          commit: { author: { date: item.created_at }, committer: { date: item.created_at } } }];
      } else if (url.includes('/pulls')) body = [item];
      else if (url.includes('/languages')) {
        if (failLanguages) throw new SourceError('HTTP_503');
        body = { TypeScript: 100 };
      }
      return { body: body as T, next };
    },
    async graphql<T>(query: string) {
      if (query.includes('contributionYears')) return { viewer: { contributionsCollection: { contributionYears: [] } } } as T;
      return Object.fromEntries([...query.matchAll(/(r\d+):node/g)].map(([, key]) => [key, {
        reviews: { nodes: [{ id: 'review', submittedAt: item.created_at, state: 'COMMENTED',
          author: reviewIdentityKnown ? { databaseId: user.id } : null }],
          pageInfo: { hasNextPage: false, endCursor: null } }
      }])) as T;
    }
  };
  try {
    const run = startRun(db, user);
    assert.equal(await new Collector(db, run, user, api).execute(1), 'running');
    assert.equal(db.prepare("SELECT cursor FROM pagination_checkpoints WHERE kind='inventory'").get()?.cursor, 'user/repos?page=2');
    assert.equal(startRun(db, user).id, run.id);
    assert.equal(await new Collector(db, run, user, api).execute(Infinity), 'partial');
    assert.equal(db.prepare('SELECT code FROM collection_errors').get()?.code, 'HTTP_503');
    assert.equal(db.prepare('SELECT count(*) n FROM commits').get()?.n, 1);
    assert.equal(db.prepare("SELECT status FROM pagination_checkpoints WHERE kind='reviews'").get()?.status, 'PARTIAL');
    assert.equal(manifest(db,run.id).progress.find(row => row.kind === 'reviews')?.observations, null);
    reviewIdentityKnown = true;
    failLanguages = false;
    assert.equal(startRun(db, user).id, run.id);
    assert.equal(await new Collector(db, run, user, api).execute(Infinity), 'complete');
    assert.equal(requests.filter(url => url.startsWith('user/repos')).length, 2);
    const refresh = startRun(db, user);
    assert.notEqual(refresh.id, run.id);
    assert.equal(await new Collector(db, refresh, user, api).execute(Infinity), 'complete');
    assert.equal(histories, 2);
    for (const table of ['repositories', 'commits','repository_commits','pull_requests','reviews','repository_languages']) {
      assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get()?.n, 1, table);
    }
  } finally {
    db.close();
  }
});

test('a completed refresh supersedes older partial runs', () => {
  const db = openStore(':memory:');
  try {
    const first = startRun(db, user);
    new Collector(db,first,user).enqueue('inventory');
    db.prepare("UPDATE sync_runs SET state='partial' WHERE id=?").run(first.id);
    const replacement = startRun(db, user, true);
    assert.ok(replacement.id > first.id);
    db.prepare("UPDATE sync_runs SET state='complete' WHERE id=?").run(replacement.id);
    assert.ok(startRun(db,user).id > replacement.id);
  } finally {
    db.close();
  }
});

test('inaccessible sources preserve unknown coverage', () => {
  const db = openStore(':memory:');
  try {
    const run = startRun(db, user);
    const collector = new Collector(db, run, user);
    collector.enqueue('repository', 'fixture/private');
    const [task] = collector.tasks(false, 1);
    collector.fail(task, new SourceError('HTTP_404'));
    const [coverage] = manifest(db, run.id).progress;
    assert.equal(coverage.status, 'UNAVAILABLE');
    assert.equal(coverage.observations, null);
    assert.equal(db.prepare('SELECT code FROM collection_errors').get()?.code, 'HTTP_404');
  } finally {
    db.close();
  }
});
