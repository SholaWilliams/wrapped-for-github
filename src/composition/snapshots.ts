// --composition pass, phase C3: frameworks and runtimes per repository-year (reports/code-composition-spec.md §4.2, §4.5).
// Manifests are parsed in memory. Only catalogue matches, version specs and counts are stored (§7).
import type { DatabaseSync } from 'node:sqlite';
import { rest, SourceError } from '../github.ts';
import { atomic, utcNow } from '../store.ts';
import { CATALOGUE_VERSION, matchFrameworks } from './catalogue.ts';
import { exclusion } from './files.ts';
import { manifestKind, parseManifest } from './manifests.ts';

type Api = { rest: <T>(endpoint: string) => Promise<{ body: T; next: string | null }> };
type Unit = { repository: number; year: number; sha: string; fullName: string };
type Tree = { tree?: { path: string; type: string; sha: string; size?: number }[]; truncated?: boolean };
type Blob = { content?: string; encoding?: string };
type Row = { status: 'VERIFIED' | 'PARTIAL' | 'UNAVAILABLE'; code: string | null; counts: { manifests: number; dependencies: number; unmatched: number } | null;
  frameworks: [string, string, string][]; runtimes: [string, string][] };

const MAX_ATTEMPTS = 3;
const CONCURRENCY = 4;
const MAX_MANIFESTS = 50;
const MAX_BLOB_BYTES = 1_000_000;
/** Deterministic PARTIAL codes: a retry returns the same answer. */
const FINAL = ['TREE_TRUNCATED', 'MANIFEST_CAP', 'MANIFEST_TOO_LARGE', 'MANIFEST_PARSE'];
const MISSING = new Set(['HTTP_403', 'HTTP_404', 'HTTP_409', 'HTTP_410', 'HTTP_422']);

/** Version specs are stored only when they look like a plain range: no paths, no URLs. */
const spec = (value: string | null) => {
  const v = (value ?? '').trim();
  return /^[\w.^~<>=*|\s,+-]{0,40}$/.test(v) && !/[/\\]/.test(v) ? v : '';
};
const runtime = (raw: string) => { const i = raw.indexOf(':'); return `${raw.slice(0, i + 1)}${spec(raw.slice(i + 1))}`; };

/** One snapshot per repository-year: the account's latest authored commit (tie: greatest sha). */
function units(db: DatabaseSync, account: number): Unit[] {
  const rows = db.prepare(`SELECT rc.repository_id AS repository, substr(c.lagos_date,1,4) AS year, c.sha, c.authored_utc AS at, r.full_name AS fullName
    FROM commits c JOIN repository_commits rc ON rc.sha=c.sha JOIN repositories r ON r.id=rc.repository_id
    WHERE c.author_id=? AND c.authored_utc IS NOT NULL AND c.lagos_date IS NOT NULL ORDER BY rc.repository_id,year`)
    .all(account) as { repository: number; year: string; sha: string; at: string; fullName: string }[];
  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.repository}:${row.year}`;
    const cur = best.get(key);
    if (!cur || row.at > cur.at || (row.at === cur.at && row.sha > cur.sha)) best.set(key, row);
  }
  return [...best.values()].map(r => ({ repository: r.repository, year: Number(r.year), sha: r.sha, fullName: r.fullName }));
}

function pending(db: DatabaseSync, account: number) {
  const old = db.prepare('SELECT sha,status,error_code,attempts,catalogue_version FROM repository_snapshots WHERE repository_id=? AND year=?');
  return units(db, account).filter(u => {
    const row = old.get(u.repository, u.year) as { sha: string; status: string; error_code: string | null; attempts: number; catalogue_version: number } | undefined;
    return !row || row.sha !== u.sha || row.catalogue_version < CATALOGUE_VERSION ||
      (row.status === 'PARTIAL' && !FINAL.includes(row.error_code ?? '') && row.attempts < MAX_ATTEMPTS);
  });
}

async function read(api: Api, unit: Unit, spend: () => void): Promise<Row> {
  let tree: Tree;
  try {
    spend();
    tree = (await api.rest<Tree>(`repos/${unit.fullName}/git/trees/${unit.sha}?recursive=1`)).body;
  } catch (error) {
    if (error instanceof SourceError && error.code === 'RATE_LIMIT_DEFERRED') throw error;
    const code = error instanceof SourceError ? error.code : 'COLLECTION_FAILED';
    return { status: MISSING.has(code) ? 'UNAVAILABLE' : 'PARTIAL', code, counts: null, frameworks: [], runtimes: [] };
  }
  let code: string | null = null;
  const fail = (c: string) => { code ??= c; };
  // ponytail: a truncated tree keeps what was listed; walking sub-trees is the upgrade path.
  if (tree.truncated) fail('TREE_TRUNCATED');
  const found = (tree.tree ?? []).filter(e => e.type === 'blob' && manifestKind(e.path) &&
    !['vendored', 'build_output'].includes(exclusion(e.path, 0) ?? ''))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (found.length > MAX_MANIFESTS) fail('MANIFEST_CAP');
  const frameworks = new Map<string, [string, string, string]>();
  const runtimes = new Map<string, [string, string]>();
  let manifests = 0, dependencies = 0, unmatched = 0;
  for (const entry of found.slice(0, MAX_MANIFESTS)) {
    if ((entry.size ?? 0) > MAX_BLOB_BYTES) { fail('MANIFEST_TOO_LARGE'); continue; }
    const kind = manifestKind(entry.path)!;
    try {
      spend();
      const blob = (await api.rest<Blob>(`repos/${unit.fullName}/git/blobs/${entry.sha}`)).body;
      const text = blob.encoding === 'base64' ? Buffer.from((blob.content ?? '').replace(/\s/g, ''), 'base64').toString('utf8') : String(blob.content ?? '');
      let parsed;
      try { parsed = parseManifest(kind, text); } catch { fail('MANIFEST_PARSE'); continue; }
      manifests++;
      for (const d of parsed.dependencies) {
        const ids = matchFrameworks(d);
        if (d.ecosystem !== 'msbuild') { dependencies++; if (!ids.length) unmatched++; }
        for (const id of ids) { const row: [string, string, string] = [id, kind, spec(d.version)]; frameworks.set(row.join('\0'), row); }
      }
      for (const raw of parsed.runtimes) { const row: [string, string] = [runtime(raw), kind]; runtimes.set(row.join('\0'), row); }
    } catch (error) {
      if (error instanceof SourceError && error.code === 'RATE_LIMIT_DEFERRED') throw error;
      fail(error instanceof SourceError ? error.code : 'COLLECTION_FAILED');
    }
  }
  return { status: code ? 'PARTIAL' : 'VERIFIED', code, counts: { manifests, dependencies, unmatched }, frameworks: [...frameworks.values()], runtimes: [...runtimes.values()] };
}

function store(db: DatabaseSync, unit: Unit, row: Row) {
  atomic(db, () => {
    const old = db.prepare('SELECT sha,attempts,catalogue_version FROM repository_snapshots WHERE repository_id=? AND year=?')
      .get(unit.repository, unit.year) as { sha: string; attempts: number; catalogue_version: number } | undefined;
    const attempts = old && old.sha === unit.sha && old.catalogue_version === CATALOGUE_VERSION ? old.attempts + 1 : 1;
    db.prepare('DELETE FROM repository_snapshots WHERE repository_id=? AND year=?').run(unit.repository, unit.year); // cascades to children
    db.prepare(`INSERT INTO repository_snapshots(repository_id,year,sha,status,error_code,attempts,manifests,dependencies,unmatched_dependencies,catalogue_version,observed_utc)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(unit.repository, unit.year, unit.sha, row.status, row.code, attempts,
      row.counts?.manifests ?? null, row.counts?.dependencies ?? null, row.counts?.unmatched ?? null, CATALOGUE_VERSION, utcNow());
    const fw = db.prepare('INSERT OR IGNORE INTO snapshot_frameworks(repository_id,year,framework_id,manifest_kind,version_spec) VALUES (?,?,?,?,?)');
    for (const [id, kind, version] of row.frameworks) fw.run(unit.repository, unit.year, id, kind, version);
    const rt = db.prepare('INSERT OR IGNORE INTO snapshot_runtimes(repository_id,year,runtime,manifest_kind) VALUES (?,?,?,?)');
    for (const [value, kind] of row.runtimes) rt.run(unit.repository, unit.year, value, kind);
  });
}

/** Processes pending repository-years until the request budget is spent. Returns counts only: no names, paths or SHAs. */
export async function collectSnapshots(db: DatabaseSync, account: number, budget: number, api: Api = { rest }) {
  const queue = pending(db, account);
  let requests = 0;
  let processed = 0;
  let deferred = false;
  const spend = () => { requests++; };
  const worker = async () => {
    while (!deferred && requests < budget) {
      const unit = queue.shift();
      if (!unit) return;
      try {
        store(db, unit, await read(api, unit, spend));
        processed++;
        if (processed % 25 === 0) console.log(`Composition: ${processed} snapshots processed, ${requests} requests in this invocation.`);
      } catch (error) {
        if (error instanceof SourceError && error.code === 'RATE_LIMIT_DEFERRED') { deferred = true; return; }
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const statuses = db.prepare('SELECT status,count(*) AS snapshots FROM repository_snapshots GROUP BY status ORDER BY status').all();
  return { processed, requests, deferred, pending: pending(db, account).length, statuses };
}
