// --composition pass, phase C2: lines changed per commit (reports/code-composition-spec.md §4.1).
import type { DatabaseSync } from 'node:sqlite';
import { rest, SourceError } from '../github.ts';
import { atomic, utcNow } from '../store.ts';
import { EXCLUSION_RULES_VERSION, exclusion, fileKey } from './files.ts';

type DiffEntry = { filename: string; status: string; additions: number; deletions: number };
type CommitDetail = { sha: string; stats?: { additions: number; deletions: number }; parents: unknown[]; files?: DiffEntry[] };
type Api = { rest: <T>(endpoint: string) => Promise<{ body: T; next: string | null }> };

const MAX_ATTEMPTS = 3;
/**
 * Final PARTIAL: all files are listed and the commit totals are exact, but GitHub reports 0 lines for some
 * oversized files. A retry returns the same answer. Analytics show the gap as unattributed lines.
 */
const FINAL_PARTIAL = 'STATS_MISMATCH';
const CONCURRENCY = 6;
// GitHub paginates files above 300 and stops at 3,000 files: 10 pages, plus a guard.
const MAX_FILE_PAGES = 12;
/** Errors that mean "not readable through this repository": try the next one. */
const MISSING = new Set(['HTTP_403', 'HTTP_404', 'HTTP_409', 'HTTP_410', 'HTTP_422']);

/** Authored and co-authored commits of the account without a final line-stats row. */
function pending(db: DatabaseSync, account: number) {
  return db.prepare(`SELECT c.sha FROM commits c LEFT JOIN commit_line_stats s ON s.sha=c.sha
    WHERE (c.author_id=? OR c.sha IN (SELECT sha FROM coauthor_repository_commits WHERE account_id=?))
    AND (s.sha IS NULL OR (s.status='PARTIAL' AND s.error_code<>? AND s.attempts<?)) ORDER BY c.authored_utc,c.sha`)
    .all(account, account, FINAL_PARTIAL, MAX_ATTEMPTS) as { sha: string }[];
}

/** Repositories holding the commit; repositories in the latest run first. */
function repositoriesFor(db: DatabaseSync, sha: string, account: number) {
  return db.prepare(`SELECT r.id,r.full_name FROM repositories r WHERE r.id IN (
      SELECT repository_id FROM repository_commits WHERE sha=?
      UNION SELECT repository_id FROM coauthor_repository_commits WHERE sha=? AND account_id=?)
    ORDER BY EXISTS (SELECT 1 FROM run_repositories rr WHERE rr.repository_id=r.id
      AND rr.run_id=(SELECT max(id) FROM sync_runs WHERE account_id=?)) DESC, r.id`)
    .all(sha, sha, account, account) as { id: number; full_name: string }[];
}

type Outcome =
  | { status: 'VERIFIED' | 'PARTIAL'; repository: number; detail: CommitDetail; files: DiffEntry[]; code: string | null }
  | { status: 'PARTIAL' | 'UNAVAILABLE'; repository: number | null; code: string };

async function fetchCommit(api: Api, db: DatabaseSync, sha: string, account: number, spend: () => void): Promise<Outcome> {
  let last = 'NO_REPOSITORY';
  let lastRepository: number | null = null;
  for (const repo of repositoriesFor(db, sha, account)) {
    lastRepository = repo.id;
    try {
      let endpoint: string | null = `repos/${repo.full_name}/commits/${sha}`;
      let detail: CommitDetail | undefined;
      const files: DiffEntry[] = [];
      for (let page = 0; endpoint; page++) {
        if (page === MAX_FILE_PAGES) throw new SourceError('FILE_PAGES_EXCEEDED');
        spend();
        const response: { body: CommitDetail; next: string | null } = await api.rest<CommitDetail>(endpoint);
        if (response.body.sha !== sha) throw new SourceError('COMMIT_MISMATCH');
        detail ??= response.body;
        files.push(...(response.body.files ?? []));
        endpoint = response.next;
      }
      const added = files.reduce((sum, f) => sum + f.additions, 0);
      const deleted = files.reduce((sum, f) => sum + f.deletions, 0);
      // Above 3,000 files GitHub stops listing; the sums then fall short of stats.
      const reconciled = detail!.stats && added === detail!.stats.additions && deleted === detail!.stats.deletions;
      return { status: reconciled ? 'VERIFIED' : 'PARTIAL', repository: repo.id, detail: detail!, files, code: reconciled ? null : FINAL_PARTIAL };
    } catch (error) {
      if (error instanceof SourceError && error.code === 'RATE_LIMIT_DEFERRED') throw error;
      last = error instanceof SourceError ? error.code : 'COLLECTION_FAILED';
      if (!MISSING.has(last)) return { status: 'PARTIAL', repository: repo.id, code: last };
    }
  }
  return { status: 'UNAVAILABLE', repository: lastRepository, code: last };
}

function store(db: DatabaseSync, sha: string, outcome: Outcome) {
  atomic(db, () => {
    const attempts = Number((db.prepare('SELECT attempts FROM commit_line_stats WHERE sha=?').get(sha) as { attempts?: number } | undefined)?.attempts ?? 0) + 1;
    db.prepare('DELETE FROM commit_line_stats WHERE sha=?').run(sha);
    const has = 'detail' in outcome;
    db.prepare(`INSERT INTO commit_line_stats(sha,repository_id,status,error_code,attempts,additions,deletions,files,parents,rules_version,observed_utc)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(sha, outcome.repository, outcome.status, outcome.code, attempts,
      has ? outcome.detail.stats?.additions ?? null : null, has ? outcome.detail.stats?.deletions ?? null : null,
      has ? outcome.files.length : null, has ? outcome.detail.parents.length : null, EXCLUSION_RULES_VERSION, utcNow());
    if (!has) return;
    const row = db.prepare('INSERT INTO commit_file_lines VALUES (?,?,?,?,?,?,?)');
    // Paths are classified here and dropped: only the key and the exclusion reason are stored.
    outcome.files.forEach((file, index) => row.run(sha, index, fileKey(file.filename),
      exclusion(file.filename, file.additions + file.deletions), file.status, file.additions, file.deletions));
  });
}

/** Processes pending commits until the request budget is spent. Returns counts only: no names, paths or SHAs. */
export async function collectLines(db: DatabaseSync, account: number, budget: number, api: Api = { rest }) {
  const queue = pending(db, account);
  let requests = 0;
  let processed = 0;
  let deferred = false;
  const spend = () => { requests++; };
  const worker = async () => {
    while (!deferred && requests < budget) {
      const next = queue.shift();
      if (!next) return;
      try {
        store(db, next.sha, await fetchCommit(api, db, next.sha, account, spend));
        processed++;
        if (processed % 250 === 0) console.log(`Composition: ${processed} commits processed, ${requests} requests in this invocation.`);
      } catch (error) {
        if (error instanceof SourceError && error.code === 'RATE_LIMIT_DEFERRED') { deferred = true; return; }
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const statuses = db.prepare('SELECT status,count(*) AS commits FROM commit_line_stats GROUP BY status ORDER BY status').all();
  return { processed, requests, deferred, pending: pending(db, account).length, statuses };
}
