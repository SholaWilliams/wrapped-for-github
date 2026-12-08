import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCoauthors } from '../src/coauthors.ts';
import { Collector, startRun } from '../src/collector.ts';
import { SourceError } from '../src/github.ts';
import { openStore } from '../src/store.ts';

const stamp = '2024-02-29T23:30:00Z';
const account = { id: 1, node_id: 'viewer', login: 'fixture', type: 'User', created_at: '2024-01-01T00:00:00Z' };
const actor = (id: number | null) => ({ user: id === null ? null : { databaseId: id } });
const connection = <T>(nodes: T[], endCursor: string | null = null) => ({
  nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor }
});

test('coauthor backfill pins histories, resumes both kinds of pagination and safely reuses completed heads', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const run = startRun(db, account);
  let requests = 0;
  let failOverflow = true;
  const commit = {
    oid: 'coauthored', author: actor(2), committer: actor(1),
    authoredDate: stamp, committedDate: stamp,
    authors: connection([actor(2), actor(null)], 'authors-page-two')
  };
  const api = {
    async rest<T>(): Promise<{ body: T; next: string | null }> { throw new Error('Unexpected REST call'); },
    async graphql<T>(query: string) {
      requests++;
      if (query.includes('authors-page-two')) {
        if (failOverflow) throw new SourceError('HTTP_503');
        return { commit: { object: { authors: connection([actor(1), actor(1)]) } } } as T;
      }
      for (const scope of ['head-a', 'head-b']) if (query.includes(scope)) assert.ok(query.includes('object(oid:'));
      assert.ok(!query.includes('author:'));
      return Object.fromEntries([...query.matchAll(/(h\d+):node.*?object\(oid:"(head-[ab])"\).*?after:(null|"page-two")/gs)]
        .map(([, alias, head, cursor]) => {
          const isFirstPage = head === 'head-a' && cursor === 'null';
          const nodes = isFirstPage ? [{ ...commit, oid: 'primary', author: actor(1), authors: connection([actor(1)]) }] :
            [commit, { ...commit, oid: 'unlinked', authors: connection([actor(2), actor(null)]) }];
          return [alias, { object: { history: connection(nodes, isFirstPage ? 'page-two' : null) } }];
        })) as T;
    }
  };
  const first = new Collector(db, run, account, api);
  first.repository({ id: 10, node_id: 'repo', owner: account, full_name: 'fixture/repo', visibility: 'private',
    default_branch: 'main', archived: false, fork: false, created_at: stamp, updated_at: stamp, pushed_at: null });
  for (const head of ['head-a', 'head-b']) first.enqueue('commits', head, 10);
  const paused = await collectCoauthors(first, 1);
  assert.equal(paused.pending, 2);
  assert.equal(db.prepare("SELECT cursor FROM pagination_checkpoints WHERE kind='coauthor_commits' AND scope='head-a'").get()?.cursor,
    'page-two');
  await collectCoauthors(first, Infinity);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coauthor_repository_commits').get()?.n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM collection_errors WHERE code='HTTP_503'").get()?.n, 2);
  failOverflow = false;
  const complete = await collectCoauthors(new Collector(db, run, account, api), Infinity);
  assert.equal(complete.pending, 0);
  assert.equal(complete.heads[0].status, 'VERIFIED');
  assert.equal(complete.heads[0].heads, 2);
  const stored = db.prepare('SELECT sha,author_id,committer_id,lagos_date FROM commits').get();
  assert.deepEqual({ ...stored }, { sha: 'coauthored', author_id: 2, committer_id: 1, lagos_date: '2024-03-01' });
  assert.equal(db.prepare('SELECT count(*) AS n FROM coauthor_repository_commits').get()?.n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM repository_commits').get()?.n, 0);

  db.prepare("UPDATE sync_runs SET state='complete' WHERE id=?").run(run.id);
  const refresh = new Collector(db, startRun(db, account), account, api);
  db.prepare('INSERT INTO run_repositories VALUES (?,10)').run(refresh.run.id);
  for (const head of ['head-a', 'head-b']) refresh.enqueue('commits', head, 10);
  const before = requests;
  const reused = await collectCoauthors(refresh, Infinity);
  assert.equal(reused.pending, 0);
  assert.equal(reused.heads[0].heads, 2);
  assert.equal(requests, before);
});
