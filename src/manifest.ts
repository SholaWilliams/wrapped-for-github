import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { reportDir, timeZone, utcNow } from './store.ts';

export function manifest(db: DatabaseSync, runId: number) {
  const run = db.prepare('SELECT id, cutoff_utc, finished_utc, state FROM sync_runs WHERE id=?').get(runId);
  const repositories = db.prepare(`SELECT visibility, owner_kind, count(*) AS count FROM repositories
    JOIN run_repositories ON repository_id=repositories.id WHERE run_id=? GROUP BY visibility,owner_kind`).all(runId);
  const calendars = db.prepare(`SELECT year,observed_utc,total,restricted,visible_commits,visible_prs,visible_reviews,visible_issues,
    (SELECT count(*) FROM calendar_entries e WHERE e.account_id=c.account_id AND e.year=c.year) AS dates
    FROM calendar_years c JOIN sync_runs r ON r.account_id=c.account_id WHERE r.id=? ORDER BY year`).all(runId);
  const progress = db.prepare(`SELECT kind,status,count(*) AS tasks,count(DISTINCT repository_id) AS repositories,
    sum(CASE WHEN pages>0 THEN records END) AS observations,sum(pages) AS pages FROM pagination_checkpoints WHERE run_id=? GROUP BY kind,status ORDER BY kind,status`).all(runId);
  const errors = db.prepare(`SELECT kind,code,count(*) AS count FROM collection_errors e
    JOIN pagination_checkpoints p ON p.id=e.checkpoint_id WHERE p.run_id=? GROUP BY kind,code ORDER BY kind,code`).all(runId);
  const coverageNotes = db.prepare(`SELECT p.kind,c.detail,count(*) AS count FROM coverage_records c
    JOIN pagination_checkpoints p ON p.id=c.checkpoint_id WHERE p.run_id=?
    AND c.detail NOT IN ('SOURCE_EXHAUSTED','MORE_PAGES')
    GROUP BY p.kind,c.detail ORDER BY p.kind,c.detail`).all(runId);
  const tables = ['accounts','repositories','commits','repository_commits','pull_requests','reviews',
    'issues','releases','calendar_entries','contributors','identities','repository_languages'];
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='coauthor_repository_commits'").get()) {
    tables.push('coauthor_repository_commits');
  }
  const records = Object.fromEntries(tables.map(table =>
    [table, db.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count]));
  const accountRecordsByLagosYear = db.prepare(`WITH personal(kind,day) AS (
    SELECT 'commits',lagos_date FROM commits WHERE author_id=(SELECT account_id FROM sync_runs WHERE id=?1)
    UNION ALL SELECT 'pull_requests',lagos_date FROM pull_requests WHERE author_id=(SELECT account_id FROM sync_runs WHERE id=?1)
    UNION ALL SELECT 'reviews',lagos_date FROM reviews WHERE reviewer_id=(SELECT account_id FROM sync_runs WHERE id=?1)
    UNION ALL SELECT 'issues',lagos_date FROM issues WHERE author_id=(SELECT account_id FROM sync_runs WHERE id=?1)
    UNION ALL SELECT 'published_releases',lagos_date FROM releases WHERE author_id=(SELECT account_id FROM sync_runs WHERE id=?1) AND draft=0
  ) SELECT substr(day,1,4) AS year, kind, count(*) AS count FROM personal
    WHERE day IS NOT NULL GROUP BY year,kind ORDER BY year,kind`).all({ '?1': runId });
  return { schemaVersion: 1, generated_utc: utcNow(), timeZone: timeZone(), run, repositories, calendars,
    progress, errors, coverageNotes, records, accountRecordsByLagosYear,
    scope: {
      counts: 'Record totals are database-wide. Checkpoint observations can overlap between branch heads.',
      coverage: 'Status applies to the named endpoint scope. Restricted calendar counts are separate from repository records.',
      commits: 'GitHub-linked primary author on reachable visible branch tips.',
      coauthorCommits: 'Separate history walk using GitHub-linked additional authors on pinned visible branch tips.',
      reviews: 'Submitted account reviews on enumerated pull requests.',
      discovery: 'Authenticated repository inventory, visible profile contribution repositories, and indexed authored PRs, issues and reviewed PRs.'
    },
    limitations: [
      'Restricted profile contributions carry no activity type or record identifier.',
      'Visible branch walks omit local-only, tag-only and unlinked activity.',
      'Repository metadata and language bytes are current snapshots.',
      'Deleted and inaccessible records can leave gaps. Search has indexing and result limits.'
    ]
  };
}

export function exportManifest(db: DatabaseSync, runId: number) {
  mkdirSync(reportDir, { recursive: true });
  const target = new URL('coverage-manifest.json', reportDir);
  const temporary = new URL('coverage-manifest.json.tmp', reportDir);
  writeFileSync(temporary, JSON.stringify(manifest(db, runId), null, 2) + '\n', 'utf8');
  renameSync(temporary, target);
}
