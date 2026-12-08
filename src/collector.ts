import type { DatabaseSync } from 'node:sqlite';
import { actor, atomic, lagosDate, upsert, utcNow } from './store.ts';
import type { Actor } from './store.ts';
import { graphql, rest, SourceError } from './github.ts';

interface Repository {
  id: number; node_id: string; owner: Actor; full_name: string; visibility: string;
  default_branch: string; archived: boolean; fork: boolean;
  created_at: string; updated_at: string; pushed_at: string | null;
}
interface Item {
  id: number; node_id: string; user?: Actor | null; number: number;
  title: string; state: string; created_at: string; updated_at: string;
  closed_at: string | null; merged_at?: string | null; pull_request?: object;
}
interface Release {
  id: number; node_id: string; author: Actor | null; tag_name: string;
  draft: boolean; prerelease: boolean; created_at: string; published_at: string | null;
}
interface Commit {
  sha: string; author: Actor | null; committer: Actor | null;
  commit: { author: { date: string } | null; committer: { date: string } | null };
}
interface Calendar {
  restrictedContributionsCount: number;
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalPullRequestReviewContributions: number;
  totalIssueContributions: number;
  totalRepositoryContributions: number;
  contributionCalendar: { totalContributions: number; weeks: { contributionDays: {date: string; contributionCount: number}[] }[] };
  commitContributionsByRepository?: { repository: { nameWithOwner: string } }[];
  pullRequestContributionsByRepository?: { repository: { nameWithOwner: string } }[];
  pullRequestReviewContributionsByRepository?: { repository: { nameWithOwner: string } }[];
  issueContributionsByRepository?: { repository: { nameWithOwner: string } }[];
}
export interface Account extends Actor { created_at: string }
interface Run { id: number; cutoff_utc: string }
export interface Task { id: number; repository_id: number | null; kind: string; scope: string; cursor: string | null; records: number }
export type Page = { next: string | null; count: number; detail?: string; apply: () => void };
interface Review { id: string; submittedAt: string | null; state: string; author: { databaseId?: number | null } | null }
interface ReviewPage {
  reviews: { nodes: (Review | null)[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null } }
}
const dayMs = 86_400_000;
const safePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function checkedCalendar(calendar: Calendar, year: number, cutoff: string) {
  const days = calendar.contributionCalendar.weeks.flatMap(week => week.contributionDays);
  const start = Date.UTC(year, 0, 1);
  const end = Math.min(Date.parse(cutoff.slice(0, 10) + 'T00:00:00Z'), Date.UTC(year, 11, 31));
  const dates = new Set(days.map(day => day.date));
  const expected = (end - start) / dayMs + 1;
  if (dates.size !== expected || days.length !== expected ||
      days.some(day => !Number.isInteger(day.contributionCount) || day.contributionCount < 0) ||
      days.reduce((sum, day) => sum + day.contributionCount, 0) !== calendar.contributionCalendar.totalContributions) {
    throw new SourceError('CALENDAR_RECONCILIATION');
  }
  for (let time = start; time <= end; time += dayMs) {
    if (!dates.has(new Date(time).toISOString().slice(0, 10))) throw new SourceError('CALENDAR_DATES');
  }
  return days;
}

export function startRun(db: DatabaseSync, viewer: Account, refresh = false): Run {
  return atomic(db, () => {
    actor(db, viewer);
    upsert(db, 'accounts', ['id'], { id: viewer.id, created_utc: viewer.created_at });
    const previous = db.prepare(`SELECT id,cutoff_utc FROM sync_runs WHERE id=(SELECT max(id) FROM sync_runs WHERE account_id=?) AND
      (state='running' OR (state='partial' AND ?=0 AND EXISTS (
        SELECT 1 FROM pagination_checkpoints WHERE run_id=sync_runs.id AND done=0
      ))) ORDER BY id DESC LIMIT 1`)
      .get(viewer.id, Number(refresh)) as Run | undefined;
    if (previous) {
      db.prepare("UPDATE sync_runs SET state='running',finished_utc=NULL WHERE id=?").run(previous.id);
      return previous;
    }
    const cutoff = utcNow();
    const result = db.prepare("INSERT INTO sync_runs(account_id,cutoff_utc,state) VALUES (?,?,'running')").run(viewer.id, cutoff);
    return { id: Number(result.lastInsertRowid), cutoff_utc: cutoff };
  });
}

export class Collector {
  db: DatabaseSync;
  run: Run;
  viewer: Account;
  api: { rest: typeof rest; graphql: typeof graphql };
  blocked = new Set<number>();

  constructor(db: DatabaseSync, run: Run, viewer: Account, api = { rest, graphql }) {
    this.db = db;
    this.run = run;
    this.viewer = viewer;
    this.api = api;
  }

  enqueue(kind: string, scope = '', repositoryId: number | null = null) {
    this.db.prepare('INSERT OR IGNORE INTO pagination_checkpoints(run_id,repository_id,kind,scope) VALUES (?,?,?,?)')
      .run(this.run.id, repositoryId, kind, scope);
  }

  repository(repo: Repository) {
    upsert(this.db, 'repositories', ['id'], {
      id: repo.id, node_id: repo.node_id, owner_id: actor(this.db, repo.owner),
      full_name: repo.full_name, visibility: repo.visibility, owner_kind: repo.owner.type,
      default_branch: repo.default_branch, archived: Number(repo.archived), fork: Number(repo.fork),
      created_utc: repo.created_at, updated_utc: repo.updated_at, pushed_utc: repo.pushed_at
    });
    upsert(this.db, 'run_repositories', ['run_id','repository_id'], { run_id: this.run.id, repository_id: repo.id });
    for (const kind of ['branches', 'pull_requests', 'issues', 'releases', 'languages']) this.enqueue(kind, '', repo.id);
  }

  recordItem(table: 'pull_requests' | 'issues', item: Item, repo: number) {
    upsert(this.db, table, ['id'], {
      id: item.id, node_id: item.node_id, repository_id: repo, number: item.number,
      author_id: actor(this.db, item.user), title: item.title, state: item.state,
      created_utc: item.created_at, updated_utc: item.updated_at, closed_utc: item.closed_at,
      lagos_date: lagosDate(item.created_at), ...(table === 'pull_requests' ? { merged_utc: item.merged_at ?? null } : {})
    });
  }

  storePage(task: Task, page: Page) {
    const count = task.records + page.count;
    const status = page.next ? 'PARTIAL' : count ? 'VERIFIED' : 'ZERO_ACTIVITY';
    if (page.next && page.next === task.cursor) throw new SourceError('PAGINATION_STALLED');
    atomic(this.db, () => {
      page.apply();
      this.db.prepare('UPDATE pagination_checkpoints SET cursor=?,status=?,done=?,records=?,pages=pages+1 WHERE id=?')
        .run(page.next, status, Number(!page.next), count, task.id);
      this.coverage(task.id, status, page.detail ?? (page.next ? 'MORE_PAGES' : 'SOURCE_EXHAUSTED'));
    });
  }

  coverage(id: number, status: string, detail: string) {
    upsert(this.db, 'coverage_records', ['checkpoint_id'], { checkpoint_id: id, observed_utc: utcNow(), status, detail });
  }

  fail(task: Task, error: unknown) {
    const code = error instanceof SourceError ? error.code : 'COLLECTION_FAILED';
    const unavailable = ['HTTP_403','HTTP_404','HTTP_410','REVIEW_PR_UNAVAILABLE','COAUTHOR_HEAD_UNAVAILABLE'].includes(code);
    const terminal = unavailable || code === 'SEARCH_INCOMPLETE_OR_CAPPED';
    const status = !task.records && unavailable
      ? 'UNAVAILABLE' : 'PARTIAL';
    atomic(this.db, () => {
      this.db.prepare('UPDATE pagination_checkpoints SET status=?,done=? WHERE id=?').run(status, Number(terminal), task.id);
      this.coverage(task.id, status, code);
      this.db.prepare('INSERT INTO collection_errors(checkpoint_id,observed_utc,code) VALUES (?,?,?)')
        .run(task.id, utcNow(), code);
    });
    this.blocked.add(task.id);
  }

  async collect(task: Task): Promise<Page> {
    const db = this.db;
    const account = this.viewer;
    const { rest, graphql } = this.api;
    const repo = task.repository_id!;
    const cutoff = this.run.cutoff_utc;
    if (task.kind === 'inventory') {
      const { body, next } = await rest<Repository[]>(task.cursor ?? 'user/repos?affiliation=owner,collaborator,organization_member&per_page=100');
      return { next, count: body.length, apply: () => body.forEach(item => this.repository(item)) };
    }
    if (task.kind === 'years') {
      const data = await graphql<{viewer: {contributionsCollection: {contributionYears: number[]}}}>(
        '{viewer{contributionsCollection{contributionYears}}}');
      const years = data.viewer.contributionsCollection.contributionYears;
      return { next: null, count: years.length, apply: () => years.forEach(year => this.enqueue('calendar', String(year))) };
    }
    if (task.kind === 'calendar') {
      const year = Number(task.scope);
      const to = cutoff.startsWith(task.scope) ? cutoff : `${year}-12-31T23:59:59Z`;
      const { viewer } = await graphql<{viewer:{contributionsCollection:Calendar}}>(
        `query($from:DateTime!,$to:DateTime!){viewer{contributionsCollection(from:$from,to:$to){
          restrictedContributionsCount totalCommitContributions totalPullRequestContributions
          totalPullRequestReviewContributions totalIssueContributions totalRepositoryContributions
          contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}
          commitContributionsByRepository(maxRepositories:100){repository{nameWithOwner}}
          pullRequestContributionsByRepository(maxRepositories:100){repository{nameWithOwner}}
          pullRequestReviewContributionsByRepository(maxRepositories:100){repository{nameWithOwner}}
          issueContributionsByRepository(maxRepositories:100){repository{nameWithOwner}}
        }}}`, { from: `${year}-01-01T00:00:00Z`, to });
      const c = viewer.contributionsCollection;
      const days = checkedCalendar(c, year, to);
      const groups = [c.commitContributionsByRepository, c.pullRequestContributionsByRepository,
        c.pullRequestReviewContributionsByRepository, c.issueContributionsByRepository];
      const detail = groups.some(group => group?.length === 100) ? 'PROFILE_REPOSITORY_DISCOVERY_MAY_BE_CAPPED' : undefined;
      return { next: null, count: days.length, detail, apply: () => {
        for (const group of groups) {
          for (const entry of group ?? []) this.enqueue('repository', entry.repository.nameWithOwner);
        }
        upsert(db, 'calendar_years', ['account_id','year'], {
          account_id: account.id, year, observed_utc: cutoff, total: c.contributionCalendar.totalContributions,
          restricted: c.restrictedContributionsCount, visible_commits: c.totalCommitContributions,
          visible_prs: c.totalPullRequestContributions, visible_reviews: c.totalPullRequestReviewContributions,
          visible_issues: c.totalIssueContributions, visible_repositories: c.totalRepositoryContributions
        });
        for (const day of days) upsert(db, 'calendar_entries', ['account_id','github_date'], {
          account_id: account.id, year, github_date: day.date, count: day.contributionCount
        });
      } };
    }
    if (task.kind === 'search') {
      const query = task.scope.replace('VIEWER', account.login);
      const { body, next } = await rest<{ total_count: number; incomplete_results: boolean; items: {repository_url:string}[] }>(
        task.cursor ?? 'search/issues?per_page=100&q=' + encodeURIComponent(query));
      const prior = db.prepare('SELECT detail FROM coverage_records WHERE checkpoint_id=?').get(task.id);
      const truncated = body.incomplete_results || body.total_count > 1000 || prior?.detail === 'SEARCH_INCOMPLETE_OR_CAPPED';
      // Commit usable pages before recording a source gap at the end.
      return { next: next ?? (truncated ? 'truncated' : null), count: body.items.length,
        detail: truncated ? 'SEARCH_INCOMPLETE_OR_CAPPED' : undefined, apply: () => {
        for (const item of body.items) {
          const path = /^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+)$/.exec(item.repository_url)?.[1];
          if (!path) throw new SourceError('UNEXPECTED_REPOSITORY_URL');
          this.enqueue('repository', path);
        }
      } };
    }
    if (task.kind === 'repository') {
      const existing = db.prepare('SELECT 1 FROM repositories r JOIN run_repositories rr ON r.id=rr.repository_id WHERE rr.run_id=? AND r.full_name=? COLLATE NOCASE')
        .get(this.run.id, task.scope);
      if (existing) return { next: null, count: 1, detail: 'ALREADY_DISCOVERED', apply: () => {} };
      const { body } = await rest<Repository>('repos/' + safePath(task.scope));
      return { next: null, count: 1, apply: () => this.repository(body) };
    }

    const metadata = db.prepare('SELECT full_name FROM repositories WHERE id=?').get(repo);
    const path = 'repos/' + safePath(String(metadata?.full_name));
    if (task.kind === 'branches') {
      const { body, next } = await rest<{commit: {sha: string}}[]>(task.cursor ?? path + '/branches?per_page=100');
      return { next, count: body.length, apply: () => {
        for (const branch of body) this.enqueue('commits', branch.commit.sha, repo);
      } };
    }
    if (task.kind === 'commits') {
      const cached = db.prepare('SELECT record_count FROM commit_walks WHERE repository_id=? AND head=? AND account_id=?')
        .get(repo, task.scope, account.id);
      if (cached) return { next: null, count: Number(cached.record_count), detail: 'REUSED_IMMUTABLE_HEAD', apply: () => {} };
      const { body, next } = await rest<Commit[]>(task.cursor ?? `${path}/commits?per_page=100&sha=${encodeURIComponent(task.scope)}&author=${encodeURIComponent(account.login)}`);
      const linked = body.filter(commit => commit.author?.id === account.id);
      if (linked.length !== body.length) throw new SourceError('COMMIT_ATTRIBUTION_MISMATCH');
      return { next, count: linked.length, apply: () => {
        for (const item of linked) {
          const authored = item.commit.author?.date ?? null;
          upsert(db, 'commits', ['sha'], { sha: item.sha, author_id: actor(db, item.author),
            committer_id: actor(db, item.committer), authored_utc: authored,
            committed_utc: item.commit.committer?.date ?? null, lagos_date: lagosDate(authored) });
          upsert(db, 'repository_commits', ['repository_id','sha'], { repository_id: repo, sha: item.sha });
        }
        if (!next) upsert(db, 'commit_walks', ['repository_id','head','account_id'], {
          repository_id: repo, head: task.scope, account_id: account.id, record_count: task.records + linked.length
        });
      } };
    }
    if (task.kind === 'pull_requests' || task.kind === 'issues') {
      const table = task.kind;
      const endpoint = table === 'pull_requests' ? 'pulls' : 'issues';
      const baseline = db.prepare(`SELECT r.cutoff_utc FROM pagination_checkpoints p JOIN sync_runs r ON r.id=p.run_id
        WHERE p.repository_id=? AND p.kind=? AND p.run_id<? AND r.account_id=?
        AND p.status IN ('VERIFIED','ZERO_ACTIVITY') AND p.done=1 ORDER BY p.run_id DESC LIMIT 1`)
        .get(repo, table, this.run.id, account.id);
      const since = baseline ? new Date(Date.parse(String(baseline.cutoff_utc)) - 2 * dayMs).toISOString() : null;
      const query = since ? 'sort=updated&direction=desc' : 'sort=created&direction=asc';
      const { body, next } = await rest<Item[]>(task.cursor ?? `${path}/${endpoint}?state=all&per_page=100&${query}`);
      const pastWindow = since !== null && body.some(item => Date.parse(item.updated_at) < Date.parse(since));
      const items = body.filter(item => !item.pull_request && (!since || Date.parse(item.updated_at) >= Date.parse(since)));
      return { next: pastWindow ? null : next, count: items.length,
        detail: since ? 'UPDATED_WINDOW_FROM_' + since : undefined, apply: () => {
        for (const item of items) this.recordItem(table, item, repo);
      } };
    }
    if (task.kind === 'releases') {
      const { body, next } = await rest<Release[]>(task.cursor ?? path + '/releases?per_page=100');
      return { next, count: body.length, apply: () => {
        for (const release of body) upsert(db, 'releases', ['id'], {
          id: release.id, node_id: release.node_id, repository_id: repo, author_id: actor(db, release.author),
          tag: release.tag_name, draft: Number(release.draft), prerelease: Number(release.prerelease),
          created_utc: release.created_at, published_utc: release.published_at, lagos_date: lagosDate(release.published_at)
        });
      } };
    }
    if (task.kind === 'languages') {
      const { body } = await rest<Record<string,number>>(path + '/languages');
      const languages = Object.entries(body);
      return { next: null, count: languages.length, apply: () => {
        db.prepare('DELETE FROM repository_languages WHERE repository_id=?').run(repo);
        for (const [language, bytes] of languages) upsert(db, 'repository_languages', ['repository_id','language'], {
          repository_id: repo, language, bytes, observed_utc: utcNow()
        });
      } };
    }
    throw new SourceError('UNKNOWN_TASK');
  }

  async collectReviews(tasks: Task[]) {
    const expressions = tasks.map(task => {
      const pr = this.db.prepare('SELECT node_id FROM pull_requests WHERE id=?').get(Number(task.scope));
      return `r${task.id}:node(id:${JSON.stringify(pr?.node_id)}){... on PullRequest{
        reviews(first:50,author:${JSON.stringify(this.viewer.login)},after:${JSON.stringify(task.cursor)}){
          nodes{id state submittedAt author{... on User{databaseId}}} pageInfo{hasNextPage endCursor}
        }
      }}`;
    });
    let result: Record<string, ReviewPage | null>;
    try {
      result = await this.api.graphql(`{${expressions.join('\n')}}`);
    } catch (error) {
      if (tasks.length > 1 && error instanceof SourceError && error.code === 'GRAPHQL_ERROR') {
        const middle = Math.ceil(tasks.length / 2);
        await this.collectReviews(tasks.slice(0, middle));
        await this.collectReviews(tasks.slice(middle));
      } else {
        for (const task of tasks) this.fail(task, error);
      }
      return;
    }
    for (const task of tasks) {
      try {
        const page = result['r' + task.id]?.reviews;
        if (!page) throw new SourceError('REVIEW_PR_UNAVAILABLE');
        const submitted: Review[] = [];
        for (const row of page.nodes) {
          if (!row) throw new SourceError('REVIEW_NODE_UNAVAILABLE');
          if (row.state === 'PENDING') continue;
          if (!row.submittedAt || row.author?.databaseId !== this.viewer.id) {
            throw new SourceError('REVIEW_ATTRIBUTION_UNRESOLVED');
          }
          submitted.push(row);
        }
        if (page.pageInfo.hasNextPage && !page.pageInfo.endCursor) throw new SourceError('REVIEW_CURSOR_MISSING');
        this.storePage(task, { next: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
          count: submitted.length, apply: () => {
            for (const review of submitted) upsert(this.db, 'reviews', ['node_id'], {
              node_id: review.id, pull_request_id: Number(task.scope), reviewer_id: this.viewer.id,
              state: review.state, submitted_utc: review.submittedAt, lagos_date: lagosDate(review.submittedAt)
            });
          }
        });
      } catch (error) {
        this.fail(task, error);
      }
    }
  }

  tasks(reviews: boolean, limit: number) {
    return (this.db.prepare(`SELECT id,repository_id,kind,scope,cursor,records FROM pagination_checkpoints
      WHERE run_id=? AND done=0 AND kind<>'coauthor_commits' AND (kind='reviews')=?
      ORDER BY CASE kind WHEN 'inventory' THEN 0 WHEN 'years' THEN 1 WHEN 'calendar' THEN 2
        WHEN 'search' THEN 3 WHEN 'repository' THEN 4 WHEN 'commits' THEN 6 ELSE 5 END,id`)
      .all(this.run.id, Number(reviews)) as unknown as Task[]).filter(task => !this.blocked.has(task.id)).slice(0, limit);
  }

  async execute(budget: number) {
    atomic(this.db, () => {
      this.enqueue('inventory');
      this.enqueue('years');
      for (const query of ['is:pr author:VIEWER','is:issue author:VIEWER','is:pr reviewed-by:VIEWER']) this.enqueue('search', query);
    });
    let spent = 0;
    while (spent < budget) {
      const tasks = this.tasks(false, Math.min(8, budget - spent));
      if (!tasks.length) break;
      await Promise.all(tasks.map(async task => {
        try {
          if (task.cursor === 'truncated') throw new SourceError('SEARCH_INCOMPLETE_OR_CAPPED');
          this.storePage(task, await this.collect(task));
        } catch (error) {
          this.fail(task, error);
        }
      }));
      spent += tasks.length;
      if (spent % 80 === 0) console.log(`Run ${this.run.id}: ${spent} source tasks processed in this invocation.`);
    }
    this.db.prepare(`INSERT OR IGNORE INTO pagination_checkpoints(run_id,repository_id,kind,scope)
      SELECT rr.run_id,pr.repository_id,'reviews',CAST(pr.id AS TEXT)
      FROM pull_requests pr JOIN run_repositories rr ON pr.repository_id=rr.repository_id WHERE rr.run_id=?`)
      .run(this.run.id);
    while (spent < budget) {
      const tasks = this.tasks(true, 25);
      if (!tasks.length) break;
      await this.collectReviews(tasks);
      spent++;
    }
    const pending = this.tasks(false, 1).length + this.tasks(true, 1).length;
    if (pending) return 'running';
    const failed = this.db.prepare(`SELECT 1 FROM pagination_checkpoints WHERE run_id=? AND
      kind<>'coauthor_commits' AND status IN ('UNAVAILABLE','PARTIAL') LIMIT 1`).get(this.run.id);
    const state = failed ? 'partial' : 'complete';
    this.db.prepare('UPDATE sync_runs SET state=?,finished_utc=? WHERE id=?').run(state, utcNow(), this.run.id);
    return state;
  }
}
