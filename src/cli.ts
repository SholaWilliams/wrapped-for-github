import { Collector, startRun } from './collector.ts';
import type { Account } from './collector.ts';
import { collectCoauthors } from './coauthors.ts';
import { collectLines } from './composition/lines.ts';
import { collectSnapshots } from './composition/snapshots.ts';
import { rest, SourceError } from './github.ts';
import { exportManifest } from './manifest.ts';
import { acquireLock, openStore } from './store.ts';

async function main() {
  const args = process.argv.slice(2);
  const coauthors = args.includes('--coauthors');
  if (coauthors) args.splice(args.indexOf('--coauthors'), 1);
  const composition = args.includes('--composition');
  if (composition) args.splice(args.indexOf('--composition'), 1);
  const refresh = args.includes('--refresh');
  if (refresh) args.splice(args.indexOf('--refresh'), 1);
  const budget = args[0] === '--pages' && args.length === 2 ? Number(args[1]) : Infinity;
  if ((args.length && budget === Infinity) || !(budget > 0) || [coauthors, refresh, composition].filter(Boolean).length > 1 ||
      (budget !== Infinity && !Number.isSafeInteger(budget))) throw new Error('USAGE: npm run sync -- [--refresh | --coauthors | --composition] [--pages N]');
  const lock = acquireLock();
  try {
    const db = openStore();
    try {
      const { body: account } = await rest<Account>('user');
      if (composition) {
        const lines = await collectLines(db, account.id, budget);
        const snapshots = await collectSnapshots(db, account.id, budget - lines.requests);
        console.log(JSON.stringify({ lines, snapshots }));
        if (lines.pending || lines.deferred || snapshots.pending || snapshots.deferred) process.exitCode = 2;
        return;
      }
      if (coauthors) {
        const run = db.prepare(`SELECT id,cutoff_utc FROM sync_runs WHERE account_id=? ORDER BY id DESC LIMIT 1`)
          .get(account.id) as { id: number; cutoff_utc: string } | undefined;
        if (!run) throw new SourceError('HISTORY_RUN_REQUIRED');
        const result = await collectCoauthors(new Collector(db, run, account), budget);
        exportManifest(db, run.id);
        console.log(JSON.stringify({ runId: run.id, ...result }));
        if (result.pending || result.heads.some(row => row.status === 'UNAVAILABLE' || row.status === 'PARTIAL')) process.exitCode = 2;
        return;
      }
      const run = startRun(db, account, refresh);
      console.log(`Sync run ${run.id} started or resumed.`);
      const state = await new Collector(db, run, account).execute(budget);
      exportManifest(db, run.id);
      console.log(`Sync run ${run.id}: ${state}. Coverage saved to reports/coverage-manifest.json.`);
      if (state === 'partial') process.exitCode = 2;
    } finally {
      db.close();
    }
  } finally {
    lock.close();
  }
}
main().catch((error: unknown) => {
  const code = error instanceof SourceError ? error.code
    : error instanceof Error && /^(?:SYNC_ALREADY_RUNNING|USAGE:|TIME_ZONE_MISMATCH|INVALID_TIME_ZONE)/.test(error.message) ? error.message : 'COLLECTOR_FAILED';
  console.error(code);
  process.exitCode = 1;
});
