import { DatabaseSync } from 'node:sqlite';
import { databaseFile, lagosDate } from './store.ts';
import { manifest } from './manifest.ts';

function requireCheck(condition: unknown, code: string) {
  if (!condition) throw new Error(code);
}

function validate(db: DatabaseSync) {
  requireCheck(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'SQLITE_INTEGRITY');
  requireCheck(db.prepare('PRAGMA foreign_key_check').all().length === 0, 'FOREIGN_KEYS');
  const run = db.prepare('SELECT id FROM sync_runs ORDER BY id DESC LIMIT 1').get();
  requireCheck(run, 'RUN_MISSING');
  const summary = manifest(db, Number(run?.id));
  requireCheck(summary.repositories.length > 0, 'INVENTORY_MISSING');
  requireCheck(summary.calendars.length > 0, 'CALENDARS_MISSING');
  const unplanned = db.prepare(`SELECT count(*) AS n FROM run_repositories rr WHERE rr.run_id=? AND
    (SELECT count(*) FROM pagination_checkpoints p WHERE p.run_id=rr.run_id AND p.repository_id=rr.repository_id
    AND p.kind IN ('branches','pull_requests','issues','releases','languages') AND p.scope='')<>5`).get(run?.id ?? null);
  requireCheck(unplanned?.n === 0, 'REPOSITORY_PLAN');
  const coverageDrift = db.prepare(`SELECT count(*) AS n FROM pagination_checkpoints p
    LEFT JOIN coverage_records c ON c.checkpoint_id=p.id
    WHERE (p.status<>'NOT_CHECKED' AND (c.status IS NULL OR c.status<>p.status)) OR
          (p.status='ZERO_ACTIVITY' AND (p.records<>0 OR p.done<>1 OR p.pages=0))`).get();
  requireCheck(coverageDrift?.n === 0, 'COVERAGE_STATE');
  const calendars = db.prepare('SELECT account_id,year,total,observed_utc FROM calendar_years').all();
  const day = 86_400_000;
  for (const calendar of calendars) {
    const year = Number(calendar.year);
    const start = Date.UTC(year, 0, 1);
    const last = Math.min(Date.UTC(year, 11, 31), Date.parse(String(calendar.observed_utc).slice(0, 10) + 'T00:00:00Z'));
    const rows = db.prepare('SELECT github_date,count FROM calendar_entries WHERE account_id=? AND year=? ORDER BY github_date')
      .all(calendar.account_id, year);
    requireCheck(rows.length === (last - start) / day + 1, 'CALENDAR_LENGTH');
    requireCheck(rows.every((row, index) => row.github_date === new Date(start + index * day).toISOString().slice(0, 10)), 'CALENDAR_DATES');
    requireCheck(rows.reduce((sum, row) => sum + Number(row.count), 0) === calendar.total, 'CALENDAR_TOTAL');
  }
  for (const [table, column] of [['commits','authored_utc'],['pull_requests','created_utc'],['issues','created_utc'],
    ['reviews','submitted_utc'],['releases','published_utc']]) {
    const dates = db.prepare(`SELECT ${column} AS stamp,lagos_date FROM ${table}`).iterate();
    for (const row of dates) requireCheck(lagosDate(row.stamp as string | null) === row.lagos_date, 'LAGOS_DATE');
  }
  requireCheck(lagosDate('2025-12-31T23:30:00Z') === '2026-01-01', 'WAT_BOUNDARY');
  console.log(JSON.stringify(summary, null, 2));
}

try {
  const db = new DatabaseSync(databaseFile, { readOnly: true });
  try {
    // Hold a consistent read snapshot while a writer may be synchronizing.
    db.exec('BEGIN');
    validate(db);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
} catch (error) {
  const code = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'VALIDATION_FAILED';
  console.error(code);
  process.exitCode = 1;
}
