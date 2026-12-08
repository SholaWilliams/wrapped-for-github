import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';

export const root = new URL('../', import.meta.url);
export const dataDir = new URL('data/', root);
export const reportDir = new URL('reports/', root);
export const databaseFile = new URL('history.sqlite', dataDir);
export const utcNow = () => new Date().toISOString();

// Record dates use one IANA time zone per archive (settings.time_zone, migration 005).
// ponytail: module-level zone; one archive per process. Pass the zone explicitly if a process ever opens two archives.
export const LEGACY_TIME_ZONE = 'Africa/Lagos';
let zone = LEGACY_TIME_ZONE;
let civil = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
export const timeZone = () => zone;
/** Throws RangeError for an unknown zone name, before anything changes. */
export function setTimeZone(next: string) {
  civil = new Intl.DateTimeFormat('sv-SE', { timeZone: next, dateStyle: 'short' });
  zone = next;
}
// Legacy name: the archive's time zone (settings.time_zone).
export const lagosDate = (instant: string | null) => instant ? civil.format(new Date(instant)) : null;

export function atomic<T>(db: DatabaseSync, action: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openStore(location: string | URL = databaseFile) {
  if (location === databaseFile) mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(location);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
  atomic(db, () => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    const migrations = ['001_initial.sql', '002_coauthorship.sql', '003_code_composition.sql', '004_repository_snapshots.sql', '005_settings.sql'];
    if (version < 0 || version > migrations.length) throw new Error('UNSUPPORTED_SCHEMA');
    for (const [index, name] of migrations.slice(version).entries()) {
      db.exec(readFileSync(new URL('migrations/' + name, root), 'utf8'));
      db.exec('PRAGMA user_version=' + (version + index + 1));
    }
  });
  const stored = (db.prepare("SELECT value FROM settings WHERE key='time_zone'").get() as { value: string } | undefined)?.value;
  const wanted = process.env.WRAPPED_TIME_ZONE || undefined;
  if (stored && wanted && wanted !== stored) { db.close(); throw new Error('TIME_ZONE_MISMATCH'); }
  const chosen = stored ?? wanted ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  try { setTimeZone(chosen); } catch { db.close(); throw new Error('INVALID_TIME_ZONE'); }
  if (!stored) db.prepare("INSERT INTO settings(key, value) VALUES ('time_zone', ?)").run(chosen);
  return db;
}

export function acquireLock() {
  mkdirSync(dataDir, { recursive: true });
  const lock = new DatabaseSync(new URL('sync-lock.sqlite', dataDir));
  try {
    lock.exec('BEGIN IMMEDIATE');
    return lock;
  } catch {
    lock.close();
    throw new Error('SYNC_ALREADY_RUNNING');
  }
}

export function upsert(db: DatabaseSync, table: string, key: string[], row: Record<string, SQLInputValue>) {
  const columns = Object.keys(row);
  const updates = columns.filter(col => !key.includes(col)).map(col => `${col}=excluded.${col}`);
  db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})
    ON CONFLICT (${key.join(',')}) DO ${updates.length ? 'UPDATE SET ' + updates.join(',') : 'NOTHING'}`)
    .run(...Object.values(row));
}

export interface Actor { id: number; node_id: string; login: string; type: string }

export function actor(db: DatabaseSync, person?: Actor | null) {
  if (!person) return null;
  upsert(db, 'contributors', ['id'], { id: person.id, node_id: person.node_id, login: person.login, kind: person.type });
  upsert(db, 'identities', ['provider','provider_id'], {
    contributor_id: person.id, provider: 'github', provider_id: String(person.id)
  });
  return person.id;
}
