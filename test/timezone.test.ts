import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { lagosDate, openStore, root, setTimeZone } from '../src/store.ts';

const tempStore = () => join(mkdtempSync(join(tmpdir(), 'wrapped-zone-')), 'history.sqlite');

test('a new store records the zone from WRAPPED_TIME_ZONE', () => {
  const db = openStore(':memory:');
  const stored = db.prepare("SELECT value FROM settings WHERE key='time_zone'").get() as { value: string };
  assert.equal(stored.value, 'Africa/Lagos');
  assert.equal(lagosDate('2026-01-01T23:30:00Z'), '2026-01-02');
  db.close();
});

test('setTimeZone changes the civil date', () => {
  try {
    setTimeZone('America/New_York');
    assert.equal(lagosDate('2026-01-01T03:00:00Z'), '2025-12-31');
  } finally {
    setTimeZone('Africa/Lagos');
  }
});

test('a different WRAPPED_TIME_ZONE stops the store with TIME_ZONE_MISMATCH', () => {
  const previous = process.env.WRAPPED_TIME_ZONE;
  const file = tempStore();
  try {
    openStore(file).close();
    process.env.WRAPPED_TIME_ZONE = 'Europe/London';
    assert.throws(() => openStore(file), /TIME_ZONE_MISMATCH/);
  } finally {
    if (previous === undefined) delete process.env.WRAPPED_TIME_ZONE;
    else process.env.WRAPPED_TIME_ZONE = previous;
    rmSync(join(file, '..'), { recursive: true, force: true });
  }
});

test('an invalid zone name stops the store with INVALID_TIME_ZONE', () => {
  const previous = process.env.WRAPPED_TIME_ZONE;
  const file = tempStore();
  try {
    process.env.WRAPPED_TIME_ZONE = 'Mars/Base';
    assert.throws(() => openStore(file), /INVALID_TIME_ZONE/);
  } finally {
    if (previous === undefined) delete process.env.WRAPPED_TIME_ZONE;
    else process.env.WRAPPED_TIME_ZONE = previous;
    rmSync(join(file, '..'), { recursive: true, force: true });
  }
});

test('an archive from before migration 005 keeps Africa/Lagos', () => {
  const previous = process.env.WRAPPED_TIME_ZONE;
  const file = tempStore();
  try {
    delete process.env.WRAPPED_TIME_ZONE;
    const db = new DatabaseSync(file);
    for (const name of ['001_initial.sql', '002_coauthorship.sql', '003_code_composition.sql', '004_repository_snapshots.sql']) {
      db.exec(readFileSync(new URL('migrations/' + name, root), 'utf8'));
    }
    db.exec('PRAGMA user_version=4');
    db.exec("INSERT INTO contributors(id, node_id, login, kind) VALUES (1, 'u1', 'example', 'User')");
    db.exec("INSERT INTO accounts(id, created_utc) VALUES (1, '2024-01-01T00:00:00Z')");
    db.exec("INSERT INTO sync_runs(id, account_id, cutoff_utc, finished_utc, state) VALUES (1, 1, '2024-12-31T00:00:00Z', '2024-12-31T00:00:00Z', 'complete')");
    db.close();
    const migrated = openStore(file);
    const stored = migrated.prepare("SELECT value FROM settings WHERE key='time_zone'").get() as { value: string };
    assert.equal(stored.value, 'Africa/Lagos');
    migrated.close();
  } finally {
    if (previous === undefined) delete process.env.WRAPPED_TIME_ZONE;
    else process.env.WRAPPED_TIME_ZONE = previous;
    rmSync(join(file, '..'), { recursive: true, force: true });
  }
});
