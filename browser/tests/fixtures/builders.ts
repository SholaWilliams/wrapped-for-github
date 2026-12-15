// Loopfolio A03: typed synthetic inputs for the local analytics engine.
// Node only. Every store lives in memory. Every name, SHA and date is fictional.
import type { DatabaseSync } from 'node:sqlite';
import { Analytics } from '../../../src/analytics/index.ts';
import { lagosDate, openStore, setTimeZone, timeZone } from '../../../src/store.ts';

const DAY_MS = 86_400_000;
const USER_ID = 1;

export interface CalendarYearSpec {
  year: number;
  /** Native contribution counts by ISO date. Every other date of the year is a verified zero. */
  counts: Readonly<Record<string, number>>;
  /** Dates left out of the stored rows and out of the receipt. They are unknown. */
  omit?: readonly string[];
}
export interface OrganizationSpec { id: number; login: string }
export interface RepositorySpec {
  id: number;
  ownerId: number;
  fullName: string;
  /** A blocked source: every receipt for this repository is UNAVAILABLE and it holds no commits. */
  blocked?: boolean;
}
export interface CommitSpec { sha: string; authoredUtc: string; repositoryId: number }
export interface StoreSpec {
  /** IANA zone for record dates. Set before any row is written, as the real store does. */
  zone: string;
  createdUtc: string;
  cutoffUtc: string;
  calendars: readonly CalendarYearSpec[];
  organizations?: readonly OrganizationSpec[];
  repositories?: readonly RepositorySpec[];
  commits?: readonly CommitSpec[];
  /** Deliberate fault: move every input date by this many days. Zero is the honest input. */
  shiftDays?: number;
}

const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
const addDaysToInstant = (instant: string, days: number) => new Date(Date.parse(instant) + days * DAY_MS).toISOString();

/** Every civil date of a year, in order. Independent of the engine. */
export function datesOf(year: number): string[] {
  const dates: string[] = [];
  for (let time = Date.UTC(year, 0, 1); new Date(time).getUTCFullYear() === year; time += DAY_MS) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

type Status = 'VERIFIED' | 'ZERO_ACTIVITY' | 'UNAVAILABLE';

function receipt(db: DatabaseSync, observedUtc: string, kind: string, records: number, repository: number | null,
  scope = '', blocked = false) {
  const status: Status = blocked ? 'UNAVAILABLE' : records > 0 ? 'VERIFIED' : 'ZERO_ACTIVITY';
  const result = db.prepare(`INSERT INTO pagination_checkpoints(run_id,repository_id,kind,scope,status,done,records,pages)
    VALUES (1,?,?,?,?,1,?,1)`).run(repository, kind, scope, status, blocked ? 0 : records);
  db.prepare('INSERT INTO coverage_records VALUES (?,?,?,?)')
    .run(result.lastInsertRowid, observedUtc, status, blocked ? 'ACCESS_BLOCKED' : 'SOURCE_EXHAUSTED');
}

function populate(db: DatabaseSync, spec: StoreSpec) {
  const shift = spec.shiftDays ?? 0;
  const repositories = spec.repositories ?? [];
  db.prepare('INSERT INTO contributors(id,login,kind) VALUES (?,?,?)').run(USER_ID, 'ayo-fictional', 'User');
  for (const org of spec.organizations ?? []) {
    db.prepare('INSERT INTO contributors(id,login,kind) VALUES (?,?,?)').run(org.id, org.login, 'Organization');
  }
  db.prepare('INSERT INTO accounts VALUES (?,?)').run(USER_ID, spec.createdUtc);
  db.prepare('INSERT INTO sync_runs VALUES (1,?,?,?,?)').run(USER_ID, spec.cutoffUtc, spec.cutoffUtc, 'complete');
  for (const repo of repositories) {
    db.prepare(`INSERT INTO repositories(id,node_id,owner_id,full_name,visibility,owner_kind,default_branch,archived,fork,
      created_utc,updated_utc) VALUES (?,?,?,?,'PRIVATE',?,'main',0,0,?,?)`)
      .run(repo.id, 'node-' + repo.id, repo.ownerId, repo.fullName, repo.ownerId === USER_ID ? 'User' : 'Organization',
        spec.createdUtc, spec.createdUtc);
    db.prepare('INSERT INTO run_repositories VALUES (1,?)').run(repo.id);
  }

  // Discovery receipts. They make the scope verified, so a gap shows as a gap and not as missing proof.
  receipt(db, spec.cutoffUtc, 'inventory', repositories.length, null);
  receipt(db, spec.cutoffUtc, 'years', spec.calendars.length, null);
  for (const scope of ['is:pr author:VIEWER', 'is:issue author:VIEWER', 'is:pr reviewed-by:VIEWER']) {
    receipt(db, spec.cutoffUtc, 'search', 0, null, scope);
  }

  for (const { year, counts, omit = [] } of spec.calendars) {
    const shifted = new Map(Object.entries(counts).map(([date, count]) => [addDays(date, shift), count]));
    const skipped = new Set(omit.map(date => addDays(date, shift)));
    const dates = datesOf(year).filter(date => !skipped.has(date));
    const total = dates.reduce((sum, date) => sum + (shifted.get(date) ?? 0), 0);
    db.prepare('INSERT INTO calendar_years VALUES (?,?,?,?,0,0,0,0,0,0)').run(USER_ID, year, spec.cutoffUtc, total);
    const add = db.prepare('INSERT INTO calendar_entries VALUES (?,?,?,?)');
    for (const date of dates) add.run(USER_ID, year, date, shifted.get(date) ?? 0);
    receipt(db, spec.cutoffUtc, 'calendar', dates.length, null, String(year));
  }

  const commitsByRepository = (id: number) => (spec.commits ?? []).filter(commit => commit.repositoryId === id);
  for (const repo of repositories) {
    const own = commitsByRepository(repo.id);
    receipt(db, spec.cutoffUtc, 'branches', 1, repo.id, '', repo.blocked);
    if (!repo.blocked) receipt(db, spec.cutoffUtc, 'commits', own.length, repo.id, 'head');
    for (const kind of ['pull_requests', 'issues', 'releases']) receipt(db, spec.cutoffUtc, kind, 0, repo.id, '', repo.blocked);
  }
  for (const commit of spec.commits ?? []) {
    const authored = shift ? addDaysToInstant(commit.authoredUtc, shift) : commit.authoredUtc;
    db.prepare('INSERT INTO commits VALUES (?,?,?,?,?,?)')
      .run(commit.sha, USER_ID, USER_ID, authored, authored, lagosDate(authored));
    db.prepare('INSERT INTO repository_commits VALUES (?,?)').run(commit.repositoryId, commit.sha);
  }
}

/**
 * Build the store, run `observe`, close the store and restore the process zone.
 * The process zone and WRAPPED_TIME_ZONE return to their earlier values.
 * `observe` must return plain data. The record zone is process-wide, so never keep an Analytics object.
 */
export function run<T>(spec: StoreSpec, observe: (analytics: Analytics, db: DatabaseSync) => T): T {
  const previous = process.env.WRAPPED_TIME_ZONE;
  const previousZone = timeZone();
  process.env.WRAPPED_TIME_ZONE = spec.zone;
  let db: DatabaseSync | undefined;
  try {
    db = openStore(':memory:');
    populate(db, spec);
    return observe(new Analytics(db), db);
  } finally {
    try {
      if (db?.isOpen) db.close();
    } finally {
      if (previous === undefined) delete process.env.WRAPPED_TIME_ZONE;
      else process.env.WRAPPED_TIME_ZONE = previous;
      setTimeZone(previousZone);
    }
  }
}
