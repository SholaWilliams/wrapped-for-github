import type { DatabaseSync } from 'node:sqlite';
import { lagosDate } from '../store.ts';
import type { ActivityKind, CommitRecord, HistoryCoverage, ObjectActivityRecord, RepositoryMetadata } from './types.ts';

export const activityKinds = ['authoredCommits', 'coauthoredCommits', 'pullRequests', 'reviews', 'issues', 'releases'] as const;
export const dayMs = 86_400_000;
export const shiftDay = (date: string, days: number) =>
  new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
export const byText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

interface Run {
  id: number;
  account_id: number;
  cutoff_utc: string;
  state: HistoryCoverage['runState'];
  created_utc: string;
}

interface Checkpoint {
  run_id: number;
  cutoff_utc: string;
  repository_id: number | null;
  kind: string;
  scope: string;
  status: string;
  evidence_status: string | null;
  done: number;
  pages: number;
  records: number;
  cursor: string | null;
  detail: string | null;
  observed_utc: string | null;
}

export interface CalendarDay {
  date: string;
  count: number;
  cutoffUtc: string;
  partial: boolean;
}

export interface LanguageSnapshot {
  observedUtc: string;
  languages: { language: string; bytes: number }[];
}

export interface HistorySnapshot {
  run: Run;
  repositories: RepositoryMetadata[];
  commits: CommitRecord[];
  authorRepositories: Map<string, number[]>;
  objects: ObjectActivityRecord[];
  calendar: CalendarDay[];
  calendarStart: string;
  coverage: HistoryCoverage;
  repositoryCoverage: Map<number, Record<ActivityKind, boolean>>;
  observedCoauthors: Set<number>;
  languages: Map<number, LanguageSnapshot>;
}

function successful(checkpoint: Checkpoint | undefined): checkpoint is Checkpoint {
  return !!checkpoint && checkpoint.done === 1 && checkpoint.cursor === null && checkpoint.pages > 0 &&
    checkpoint.status === checkpoint.evidence_status &&
    (checkpoint.status === 'VERIFIED' && checkpoint.records > 0 ||
     checkpoint.status === 'ZERO_ACTIVITY' && checkpoint.records === 0);
}

const checkpointKey = (kind: string, scope = '', repo: number | null = null) =>
  JSON.stringify([kind, scope, repo]);

function selectedRun(db: DatabaseSync, accountId?: number) {
  const accounts = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 2').all();
  if (accountId === undefined && accounts.length > 1) throw new Error('Specify an account ID for a multi-account store.');
  const id = accountId ?? accounts[0]?.id ?? null;
  const run = db.prepare(`SELECT r.id,r.account_id,r.cutoff_utc,r.state,a.created_utc FROM sync_runs r
    JOIN accounts a ON a.id=r.account_id WHERE r.account_id=? ORDER BY r.id DESC LIMIT 1`).get(id) as Run | undefined;
  if (!run) throw new Error('No history run exists for the selected account.');
  return run;
}

function verifiedCalendars(db: DatabaseSync, run: Run, checkpoints: Checkpoint[]) {
  const years = db.prepare('SELECT year,total,observed_utc FROM calendar_years WHERE account_id=?')
    .all(run.account_id) as { year: number; total: number; observed_utc: string }[];
  const readDays = db.prepare(`SELECT github_date AS date,count FROM calendar_entries
    WHERE account_id=? AND year=? ORDER BY github_date`);
  const result: CalendarDay[] = [];
  for (const { year, total, observed_utc: cutoffUtc } of years) {
    const checkpoint = checkpoints.find(task => task.kind === 'calendar' && task.scope === String(year) &&
      task.cutoff_utc === cutoffUtc && successful(task));
    if (!successful(checkpoint)) continue;
    const start = `${year}-01-01`;
    const cutoffDate = cutoffUtc.slice(0, 10);
    const end = [`${year}-12-31`, cutoffDate].sort()[0];
    const expected = (Date.parse(end) - Date.parse(start)) / dayMs + 1;
    const days = readDays.all(run.account_id, year) as { date: string; count: number }[];
    if (expected > 0 && expected === days.length && checkpoint.records === expected &&
        days.every(({ date }, index) => date === shiftDay(start, index)) &&
        days.reduce((sum, { count }) => sum + count, 0) === total) {
      result.push(...days.map(day => ({ ...day, cutoffUtc, partial: day.date === cutoffDate })));
    }
  }
  return result.sort((a, b) => byText(a.date, b.date));
}

function readRepositories(db: DatabaseSync, run: Run): RepositoryMetadata[] {
  const rows = db.prepare(`SELECT r.id,r.full_name AS fullName,r.owner_id AS ownerId,r.owner_kind AS ownerKind,
      r.visibility,max(rr.run_id) AS lastSeenRunId
    FROM run_repositories rr JOIN sync_runs s ON s.id=rr.run_id JOIN repositories r ON r.id=rr.repository_id
    WHERE s.account_id=? GROUP BY r.id ORDER BY r.id`).all(run.account_id) as unknown as
    Omit<RepositoryMetadata, 'ownedByAccount' | 'inLatestRun'>[];
  return rows.map(row => ({ ...row, ownedByAccount: row.ownerId === run.account_id, inLatestRun: row.lastSeenRunId === run.id }));
}

function readEvents(db: DatabaseSync, run: Run) {
  const scope = `SELECT DISTINCT rr.repository_id FROM run_repositories rr JOIN sync_runs s ON s.id=rr.run_id
    WHERE s.account_id=?1`;
  const hasCoauthors = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='coauthor_repository_commits'").get();
  const coauthorLinks = hasCoauthors ?
    'UNION ALL SELECT repository_id,sha,0,1 FROM coauthor_repository_commits WHERE account_id=?1' : '';
  const links = db.prepare(`WITH scope AS (${scope}), memberships(repository_id,sha,primary_link,coauthor_link) AS (
      SELECT repository_id,sha,1,0 FROM repository_commits ${coauthorLinks}
    ) SELECT c.sha,c.committer_id,c.authored_utc,c.committed_utc,c.lagos_date,m.repository_id,
      max(CASE WHEN c.author_id=?1 THEN m.primary_link ELSE 0 END) AS is_primary, max(m.coauthor_link) AS is_coauthor
    FROM memberships m JOIN commits c ON c.sha=m.sha JOIN scope ON scope.repository_id=m.repository_id
    WHERE c.author_id=?1 OR c.committer_id=?1 OR m.coauthor_link=1
    GROUP BY c.sha,m.repository_id ORDER BY c.sha,m.repository_id`).all({ '?1': run.account_id }) as unknown as {
      sha: string; committer_id: number | null; authored_utc: string | null; committed_utc: string | null;
      lagos_date: string | null; repository_id: number; is_primary: number; is_coauthor: number;
    }[];
  const cutoff = Date.parse(run.cutoff_utc);
  const commits = new Map<string, CommitRecord & { repositoryIds: number[] }>();
  const authorRepositories = new Map<string, number[]>();
  const observedCoauthors = new Set<number>();
  for (const row of links) {
    if (row.is_coauthor) observedCoauthors.add(row.repository_id);
    if (row.is_primary || row.is_coauthor) {
      const repositories = authorRepositories.get(row.sha) ?? [];
      repositories.push(row.repository_id);
      authorRepositories.set(row.sha, repositories);
    }
    const existing = commits.get(row.sha);
    if (existing) {
      existing.repositoryIds.push(row.repository_id);
      existing.isPrimaryAuthor ||= Boolean(row.is_primary);
      existing.isCoAuthor ||= Boolean(row.is_coauthor);
      continue;
    }
    commits.set(row.sha, {
      id: row.sha, kind: 'commit', repositoryIds: [row.repository_id], isPrimaryAuthor: Boolean(row.is_primary),
      isCoAuthor: Boolean(row.is_coauthor), isCommitter: row.committer_id === run.account_id,
      authoredUtc: row.authored_utc, committedUtc: row.committed_utc, authoredDate: row.lagos_date,
      committedDate: lagosDate(row.committed_utc), attributionConfidence: 'github_linked_account_id'
    });
  }

  const objects = db.prepare(`WITH scope AS (${scope}), activity(kind,id,repo,stamp,date) AS (
    SELECT 'pullRequests',node_id,repository_id,created_utc,lagos_date FROM pull_requests WHERE author_id=?1
    UNION ALL SELECT 'reviews',r.node_id,p.repository_id,r.submitted_utc,r.lagos_date FROM reviews r
      JOIN pull_requests p ON p.id=r.pull_request_id WHERE r.reviewer_id=?1 AND r.state<>'PENDING'
    UNION ALL SELECT 'issues',node_id,repository_id,created_utc,lagos_date FROM issues WHERE author_id=?1
    UNION ALL SELECT 'releases',node_id,repository_id,published_utc,lagos_date FROM releases
      WHERE author_id=?1 AND draft=0 AND published_utc IS NOT NULL
  ) SELECT kind,id,repo,stamp,date FROM activity JOIN scope ON scope.repository_id=repo`)
    .all({ '?1': run.account_id }) as unknown as
    { kind: ObjectActivityRecord['kind']; id: string; repo: number; stamp: string; date: string }[];
  return {
    commits: [...commits.values()],
    authorRepositories,
    observedCoauthors,
    objects: objects.filter(row => Date.parse(row.stamp) <= cutoff).map<ObjectActivityRecord>(row => ({
      kind: row.kind, id: row.id, repositoryIds: [row.repo], occurredUtc: row.stamp,
      date: row.date, attributionConfidence: 'github_linked_account_id'
    })).sort((a, b) => Date.parse(a.occurredUtc) - Date.parse(b.occurredUtc) || byText(a.id, b.id))
  };
}

function readCheckpointCoverage(db: DatabaseSync, run: Run, repositories: RepositoryMetadata[], observedCoauthors: Set<number>) {
  const checkpoints = db.prepare(`SELECT p.*,r.cutoff_utc,c.status AS evidence_status,c.detail,c.observed_utc
    FROM pagination_checkpoints p JOIN sync_runs r ON r.id=p.run_id
    LEFT JOIN coverage_records c ON c.checkpoint_id=p.id
    WHERE r.account_id=? AND (p.run_id=? OR p.kind IN ('pull_requests','issues','calendar')) ORDER BY p.run_id`)
    .all(run.account_id, run.id) as unknown as Checkpoint[];
  const current = new Map<string, Checkpoint>();
  const verifiedObjects = new Map<string, Checkpoint>();
  const currentByRepo = new Map<number, Checkpoint[]>();
  for (const task of checkpoints) {
    const key = checkpointKey(task.kind, task.scope, task.repository_id);
    if (task.run_id === run.id) {
      current.set(key, task);
      if (task.repository_id !== null) {
        const tasks = currentByRepo.get(task.repository_id) ?? [];
        tasks.push(task);
        currentByRepo.set(task.repository_id, tasks);
      }
    }
    if (!['pull_requests','issues'].includes(task.kind) || !successful(task)) continue;
    const baseline = verifiedObjects.get(key);
    const baselineWindow = baseline && new Date(Date.parse(baseline.cutoff_utc) - 2 * dayMs).toISOString();
    if (task.detail === 'SOURCE_EXHAUSTED' || baselineWindow && task.detail === 'UPDATED_WINDOW_FROM_' + baselineWindow) {
      verifiedObjects.set(key, task);
    }
  }

  const calendarTasks = [...current.values()].filter(task => task.kind === 'calendar');
  const years = current.get(checkpointKey('years'));
  const calendarYearsDiscovered = successful(years) && years.records === calendarTasks.length;
  const discoveryVerified = successful(current.get(checkpointKey('inventory'))) && calendarYearsDiscovered &&
    ['is:pr author:VIEWER','is:issue author:VIEWER','is:pr reviewed-by:VIEWER'].every(scope =>
      successful(current.get(checkpointKey('search', scope)))) &&
    [...current.values()].filter(task => task.kind === 'repository' || task.kind === 'calendar')
      .every(task => successful(task) && task.detail !== 'PROFILE_REPOSITORY_DISCOVERY_MAY_BE_CAPPED');

  const prScopes = db.prepare(`SELECT CAST(p.id AS TEXT) AS scope,p.repository_id FROM pull_requests p
    JOIN run_repositories rr ON rr.repository_id=p.repository_id WHERE rr.run_id=? AND julianday(p.created_utc)<=julianday(?)`)
    .all(run.id, run.cutoff_utc) as {scope: string; repository_id: number}[];
  const missingReviews = new Set(prScopes.filter(pr => !successful(current.get(checkpointKey('reviews', pr.scope, pr.repository_id))))
    .map(pr => pr.repository_id));
  const repositoryCoverage = new Map<number, Record<ActivityKind, boolean>>();
  const languages = new Map<number, LanguageSnapshot>();
  const readLanguages = db.prepare('SELECT language,bytes,observed_utc FROM repository_languages WHERE repository_id=? ORDER BY language');
  for (const { id, inLatestRun } of repositories) {
    const branches = current.get(checkpointKey('branches', '', id));
    const heads = (currentByRepo.get(id) ?? []).filter(task => task.kind === 'commits');
    const coauthorHeads = heads.map(head => current.get(checkpointKey('coauthor_commits', head.scope, id)));
    if (coauthorHeads.some(head => head?.pages)) observedCoauthors.add(id);
    const pullRequests = inLatestRun && verifiedObjects.get(checkpointKey('pull_requests', '', id))?.run_id === run.id;
    repositoryCoverage.set(id, {
      authoredCommits: inLatestRun && successful(branches) && (branches.records === 0 || heads.length > 0) && heads.every(successful),
      coauthoredCommits: inLatestRun && successful(branches) && (branches.records === 0 || heads.length > 0) &&
        coauthorHeads.every(successful),
      pullRequests,
      reviews: pullRequests && !missingReviews.has(id),
      issues: inLatestRun && verifiedObjects.get(checkpointKey('issues', '', id))?.run_id === run.id,
      releases: inLatestRun && successful(current.get(checkpointKey('releases', '', id)))
    });
    const task = current.get(checkpointKey('languages', '', id));
    if (!inLatestRun || !successful(task) || !task.observed_utc) continue;
    const rows = readLanguages.all(id) as { language: string; bytes: number; observed_utc: string }[];
    if (rows.length === task.records && rows.every(row => Date.parse(row.observed_utc) >= Date.parse(run.cutoff_utc) &&
        Date.parse(row.observed_utc) <= Date.parse(task.observed_utc!))) {
      languages.set(id, { observedUtc: task.observed_utc, languages: rows.map(({ language, bytes }) => ({ language, bytes })) });
    }
  }
  return { checkpoints, calendarYearsDiscovered, discoveryVerified, repositoryCoverage, languages };
}

export function readHistorySnapshot(db: DatabaseSync, accountId?: number): HistorySnapshot {
  db.exec('SAVEPOINT analytics_snapshot');
  try {
    const run = selectedRun(db, accountId);
    const repositories = readRepositories(db, run);
    const events = readEvents(db, run);
    const evidence = readCheckpointCoverage(db, run, repositories, events.observedCoauthors);
    const calendar = verifiedCalendars(db, run, evidence.checkpoints);
    const calendarStart = [run.created_utc.slice(0, 4) + '-01-01', calendar[0]?.date].filter(Boolean).sort()[0]!;
    const coverage: HistoryCoverage = {
      runId: run.id, runState: run.state, cutoffUtc: run.cutoff_utc,
      discoveryVerified: evidence.discoveryVerified, calendarYearsDiscovered: evidence.calendarYearsDiscovered,
      repositoriesInLatestRun: repositories.filter(repo => repo.inLatestRun).length,
      activity: coverageFor(evidence.repositoryCoverage, evidence.discoveryVerified, events.observedCoauthors.size > 0),
      committedCommits: 'stored_authorship_records_only'
    };
    return { run, repositories, ...events, calendar, calendarStart, coverage,
      repositoryCoverage: evidence.repositoryCoverage, languages: evidence.languages };
  } finally {
    db.exec('RELEASE analytics_snapshot');
  }
}

export function coverageFor(repositories: Map<number, Record<ActivityKind, boolean>>, scopeVerified: boolean, observedCoauthors: boolean) {
  return Object.fromEntries(activityKinds.map(kind => {
    const verifiedRepositories = [...repositories.values()].filter(coverage => coverage[kind]).length;
    return [kind, {
      status: scopeVerified && verifiedRepositories === repositories.size ? 'verified' :
        verifiedRepositories || kind === 'coauthoredCommits' && observedCoauthors ? 'partial' : 'unavailable',
      verifiedRepositories, scopedRepositories: repositories.size
    }];
  })) as HistoryCoverage['activity'];
}
