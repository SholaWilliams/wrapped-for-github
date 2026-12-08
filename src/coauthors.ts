import type { Collector, Page, Task } from './collector.ts';
import { SourceError } from './github.ts';
import { atomic, lagosDate, utcNow } from './store.ts';

interface HeadTask extends Task { repository_id: number; node_id: string }
interface GitActor { user: { databaseId: number | null } | null }
interface Connection<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}
interface Commit {
  oid: string;
  author: GitActor | null;
  committer: GitActor | null;
  authoredDate: string;
  committedDate: string;
  authors: Connection<GitActor>;
}
type HeadPage = { object: { history: Connection<Commit> } | null } | null;

const kind = 'coauthor_commits';
const authorFields = 'nodes{user{databaseId}} pageInfo{hasNextPage endCursor}';
const quoted = JSON.stringify;
const objectQuery = (alias: string, repo: string, sha: string, fields: string) =>
  `${alias}:node(id:${quoted(repo)}){... on Repository{object(oid:${quoted(sha)}){... on Commit{${fields}}}}}`;

function next<T>({ pageInfo }: Connection<T>, current: string | null) {
  if (!pageInfo.hasNextPage) return null;
  if (!pageInfo.endCursor || pageInfo.endCursor === current) throw new SourceError('COAUTHOR_CURSOR_INVALID');
  return pageInfo.endCursor;
}

async function linkedCoauthor(collector: Collector, repo: string, commit: Commit) {
  const account = collector.viewer.id;
  if (commit.author?.user?.databaseId === account) return false;
  let page = commit.authors;
  let cursor: string | null = null;
  const visited = new Set<string>();
  for (;;) {
    const coauthors = cursor === null ? page.nodes.slice(1) : page.nodes;
    if (coauthors.some(actor => actor?.user?.databaseId === account)) return true;
    if (page.nodes.some(actor => !actor)) throw new SourceError('COAUTHOR_ACTOR_UNAVAILABLE');
    cursor = next(page, cursor);
    if (!cursor) return false;
    if (visited.has(cursor)) throw new SourceError('COAUTHOR_CURSOR_INVALID');
    visited.add(cursor);
    const query = objectQuery('commit', repo, commit.oid, `authors(first:100,after:${quoted(cursor)}){${authorFields}}`);
    const { commit: result } = await collector.api.graphql<{commit: {object: {authors: Connection<GitActor>} | null} | null}>('{' + query + '}');
    if (!result?.object?.authors) throw new SourceError('COAUTHOR_ACTORS_UNAVAILABLE');
    page = result.object.authors;
  }
}

async function pageFor(collector: Collector, task: HeadTask, result: HeadPage): Promise<Page> {
  const history = result?.object?.history;
  if (!history) throw new SourceError('COAUTHOR_HEAD_UNAVAILABLE');
  const cursor = next(history, task.cursor);
  const matches: Commit[] = [];
  for (const commit of history.nodes) {
    if (!commit?.oid || !commit.authors) throw new SourceError('COAUTHOR_COMMIT_UNAVAILABLE');
    if (await linkedCoauthor(collector, task.node_id, commit)) matches.push(commit);
  }
  return {
    next: cursor, count: matches.length,
    apply: () => {
      const contributor = collector.db.prepare('INSERT OR IGNORE INTO contributors(id) VALUES (?)');
      const store = collector.db.prepare(`INSERT INTO commits VALUES (?,?,?,?,?,?)
        ON CONFLICT(sha) DO NOTHING`);
      const link = collector.db.prepare('INSERT OR IGNORE INTO coauthor_repository_commits VALUES (?,?,?)');
      for (const commit of matches) {
        const author = commit.author?.user?.databaseId ?? null;
        const committer = commit.committer?.user?.databaseId ?? null;
        if (author !== null) contributor.run(author);
        if (committer !== null) contributor.run(committer);
        store.run(commit.oid, author, committer, commit.authoredDate, commit.committedDate, lagosDate(commit.authoredDate));
        link.run(collector.viewer.id, task.repository_id, commit.oid);
      }
    }
  };
}

async function collectBatch(collector: Collector, tasks: HeadTask[]) {
  const query = '{' + tasks.map((task, index) => objectQuery('h' + index, task.node_id, task.scope,
    `history(first:100,after:${quoted(task.cursor)}){nodes{oid authoredDate committedDate
      author{user{databaseId}} committer{user{databaseId}} authors(first:10){${authorFields}}}
      pageInfo{hasNextPage endCursor}}`)).join('\n') + '}';
  let result: Record<string, HeadPage>;
  try {
    result = await collector.api.graphql<Record<string, HeadPage>>(query);
  } catch (error) {
    if (tasks.length > 1 && error instanceof SourceError && error.code === 'GRAPHQL_ERROR') {
      const middle = Math.ceil(tasks.length / 2);
      await collectBatch(collector, tasks.slice(0, middle));
      await collectBatch(collector, tasks.slice(middle));
    } else {
      for (const task of tasks) collector.fail(task, error);
    }
    return;
  }
  for (const [index, task] of tasks.entries()) {
    try {
      collector.storePage(task, await pageFor(collector, task, result['h' + index]));
    } catch (error) {
      collector.fail(task, error);
    }
  }
}

export async function collectCoauthors(collector: Collector, budget: number) {
  const { db, run } = collector;
  const startedUtc = utcNow();
  atomic(db, () => {
    db.prepare(`INSERT OR IGNORE INTO pagination_checkpoints(run_id,repository_id,kind,scope)
      SELECT p.run_id,p.repository_id,?,p.scope FROM pagination_checkpoints p
      JOIN run_repositories rr USING(run_id,repository_id) WHERE p.run_id=? AND p.kind='commits'`).run(kind, run.id);
    db.prepare(`WITH prior AS (
      SELECT p.repository_id,p.scope,p.status,p.records,
        row_number() OVER (PARTITION BY p.repository_id,p.scope ORDER BY p.run_id DESC) AS rank
      FROM pagination_checkpoints p JOIN sync_runs s ON s.id=p.run_id
      JOIN coverage_records c ON c.checkpoint_id=p.id WHERE p.kind=? AND p.done=1 AND p.cursor IS NULL
      AND p.run_id<? AND s.account_id=?
      AND p.pages>0 AND ((p.status='VERIFIED' AND p.records>0) OR (p.status='ZERO_ACTIVITY' AND p.records=0))
      AND p.status=c.status)
      UPDATE pagination_checkpoints AS current SET status=prior.status,done=1,records=prior.records,pages=1
      FROM prior
      WHERE current.run_id=? AND current.kind=? AND current.status='NOT_CHECKED'
      AND prior.rank=1
      AND prior.repository_id=current.repository_id AND prior.scope=current.scope`)
      .run(kind, run.id, collector.viewer.id, run.id, kind);
    db.prepare(`INSERT OR IGNORE INTO coverage_records
      SELECT id,?,status,'REUSED_COAUTHOR_HEAD' FROM pagination_checkpoints WHERE run_id=? AND kind=? AND done=1`)
      .run(startedUtc, run.id, kind);
  });
  const pending = db.prepare(`SELECT p.id,p.repository_id,p.kind,p.scope,p.cursor,p.records,r.node_id
    FROM pagination_checkpoints p JOIN repositories r ON r.id=p.repository_id
    WHERE p.run_id=? AND p.kind=? AND p.done=0 ORDER BY p.pages,p.id`);
  let pages = 0;
  while (pages < budget) {
    const tasks = (pending.all(run.id, kind) as unknown as HeadTask[])
      .filter(task => !collector.blocked.has(task.id)).slice(0, Math.min(6, budget - pages));
    if (!tasks.length) break;
    await collectBatch(collector, tasks);
    pages += tasks.length;
    if (pages % 120 === 0) console.log(`Co-author backfill processed ${pages} head pages in this invocation.`);
    if (tasks.some(task => collector.blocked.has(task.id)) && db.prepare(`SELECT 1 FROM collection_errors e
      JOIN pagination_checkpoints p ON p.id=e.checkpoint_id WHERE p.run_id=? AND p.kind=? AND p.done=0
      AND e.code='RATE_LIMIT_DEFERRED' AND e.observed_utc >= ? LIMIT 1`).get(run.id, kind, startedUtc)) break;
  }
  const incomplete = pending.all(run.id, kind);
  const fetched = db.prepare(`SELECT status,count(*) AS heads FROM pagination_checkpoints WHERE run_id=? AND kind=?
    GROUP BY status ORDER BY status`).all(run.id, kind);
  return { pages, pending: incomplete.length, heads: fetched };
}
