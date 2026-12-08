import type { DatabaseSync } from 'node:sqlite';
import { framework, majorVersion, runtimeLabel } from '../composition/catalogue.ts';
import { languageOf } from '../composition/files.ts';
import type {
  CodeComposition, CommitLines, CompositionExclusion, CoverageStatus, DateRange, FrameworkExposure,
  LanguageLines, RepositoryComposition, RuntimeUse, StackUpgrade
} from './types.ts';

// Code composition over stored line and snapshot rows (reports/code-composition-spec.md §5, §12.3).
export const RULES_VERSION = 2;
export const BULK_FILES = 100;
export const BULK_LINES = 50_000;
export const LARGE_FILE_LINES = 3_000;

const DATA_KEYS = new Set(['.kml', '.kmz', '.log', '.geojson', '.map', '.lst']);
const REASONS: CompositionExclusion[] =
  ['lockfile', 'vendored', 'build_output', 'generated', 'data', 'bulk_import', 'large_added_file'];

export interface LineRow {
  sha: string; repositoryId: number | null; status: string; errorCode: string | null;
  additions: number | null; deletions: number | null; parents: number | null;
}
export interface FileRow {
  sha: string; fileKey: string; exclusion: string | null; fileStatus: string; additions: number; deletions: number;
}
export interface SnapshotRow { repositoryId: number; year: number; status: string }
export interface CompositionData {
  /** False when the line tables do not exist (older schema). */
  linesAvailable: boolean;
  snapshotsAvailable: boolean;
  lines: LineRow[];
  files: FileRow[];
  snapshots: SnapshotRow[];
  frameworks: { repositoryId: number; year: number; frameworkId: string; versionSpec: string }[];
  runtimes: { repositoryId: number; year: number; runtime: string }[];
}

export const emptyCompositionData = (): CompositionData => ({
  linesAvailable: false, snapshotsAvailable: false, lines: [], files: [], snapshots: [], frameworks: [], runtimes: []
});

export function readComposition(db: DatabaseSync): CompositionData {
  const names = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[])
    .map(row => row.name));
  const data = emptyCompositionData();
  if (names.has('commit_line_stats') && names.has('commit_file_lines')) {
    data.linesAvailable = true;
    data.lines = db.prepare(`SELECT sha, repository_id AS repositoryId, status, error_code AS errorCode, additions, deletions, parents
      FROM commit_line_stats`).all() as unknown as LineRow[];
    data.files = db.prepare(`SELECT sha, file_key AS fileKey, exclusion, file_status AS fileStatus, additions, deletions
      FROM commit_file_lines`).all() as unknown as FileRow[];
  }
  if (names.has('repository_snapshots') && names.has('snapshot_frameworks') && names.has('snapshot_runtimes')) {
    data.snapshotsAvailable = true;
    data.snapshots = db.prepare('SELECT repository_id AS repositoryId, year, status FROM repository_snapshots')
      .all() as unknown as SnapshotRow[];
    data.frameworks = db.prepare(`SELECT repository_id AS repositoryId, year, framework_id AS frameworkId, version_spec AS versionSpec
      FROM snapshot_frameworks`).all() as unknown as CompositionData['frameworks'];
    data.runtimes = db.prepare('SELECT repository_id AS repositoryId, year, runtime FROM snapshot_runtimes')
      .all() as unknown as CompositionData['runtimes'];
  }
  return data;
}

type LineStatus = 'verified' | 'partial' | 'unavailable';
interface Classified {
  sha: string;
  repositoryId: number | null;
  status: LineStatus;
  merge: boolean;
  bulk: boolean;
  /** GitHub commit totals. */
  added: number;
  deleted: number;
  languages: Map<string, { type: LanguageLines['type']; added: number; deleted: number }>;
  excluded: Record<CompositionExclusion, number>;
  unattributed: number;
}

const zeroExcluded = () => Object.fromEntries(REASONS.map(reason => [reason, 0])) as Record<CompositionExclusion, number>;
const isDataKey = (key: string) => /^\.\d+$/.test(key) || DATA_KEYS.has(key);
const changedOf = (c: Classified) => { let n = 0; for (const l of c.languages.values()) n += l.added + l.deleted; return n; };

function classifyCommit(row: LineRow, files: FileRow[]): Classified {
  const status: LineStatus = row.status === 'VERIFIED' ? 'verified' : row.status === 'PARTIAL' ? 'partial' : 'unavailable';
  const out: Classified = {
    sha: row.sha, repositoryId: row.repositoryId, status, merge: (row.parents ?? 0) > 1, bulk: false, added: 0, deleted: 0,
    languages: new Map(), excluded: zeroExcluded(), unattributed: 0
  };
  if (status === 'unavailable' || out.merge) return out;
  const reasons = files.map(file => (file.exclusion ?? (isDataKey(file.fileKey) ? 'data' : null)) as CompositionExclusion | null);
  const open = files.filter((_, i) => reasons[i] === null);
  out.bulk = open.filter(file => file.fileStatus === 'added').length >= BULK_FILES ||
    open.reduce((sum, file) => sum + file.additions + file.deletions, 0) >= BULK_LINES;
  let listed = 0;
  files.forEach((file, i) => {
    listed += file.additions + file.deletions;
    const reason = reasons[i] ?? (out.bulk ? 'bulk_import'
      : file.fileStatus === 'added' && file.additions > LARGE_FILE_LINES ? 'large_added_file' : null);
    if (reason) { out.excluded[reason] += file.additions + file.deletions; return; }
    const { language, type } = languageOf(file.fileKey);
    const entry = out.languages.get(language) ?? { type, added: 0, deleted: 0 };
    entry.added += file.additions;
    entry.deleted += file.deletions;
    out.languages.set(language, entry);
  });
  out.added = row.additions ?? files.reduce((sum, file) => sum + file.additions, 0);
  out.deleted = row.deletions ?? files.reduce((sum, file) => sum + file.deletions, 0);
  const unattributed = Math.max(0, out.added + out.deleted - listed);
  if (out.bulk) out.excluded.bulk_import += unattributed; else out.unattributed = unattributed;
  return out;
}

interface Snapshot {
  status: LineStatus;
  frameworks: Map<string, string[]>;
  runtimes: { label: string; platform: string }[];
}

export interface CompositionContext {
  linesAvailable: boolean;
  snapshotsAvailable: boolean;
  commits: Map<string, Classified>;
  snapshots: Map<string, Snapshot>;
  upgrades: StackUpgrade[];
}

const snapKey = (repositoryId: number, year: number) => `${repositoryId}:${year}`;
const present = (snapshot: Snapshot | undefined): snapshot is Snapshot =>
  snapshot !== undefined && snapshot.status !== 'unavailable';

function upgradesOf(snapshots: Map<string, Snapshot>): StackUpgrade[] {
  const byRepository = new Map<number, number[]>();
  for (const [key, snapshot] of snapshots) {
    if (!present(snapshot)) continue;
    const [repo, year] = key.split(':').map(Number);
    byRepository.set(repo, [...(byRepository.get(repo) ?? []), year]);
  }
  const out: StackUpgrade[] = [];
  for (const [repositoryId, years] of byRepository) {
    years.sort((a, b) => a - b);
    for (let i = 1; i < years.length; i++) {
      const a = snapshots.get(snapKey(repositoryId, years[i - 1]))!;
      const b = snapshots.get(snapKey(repositoryId, years[i]))!;
      const year = years[i];
      const platforms = (s: Snapshot) => {
        const map = new Map<string, Set<string>>();
        for (const r of s.runtimes) map.set(r.platform, (map.get(r.platform) ?? new Set()).add(r.label));
        return map;
      };
      const pa = platforms(a);
      const pb = platforms(b);
      for (const platform of [...new Set([...pa.keys(), ...pb.keys()])].sort()) {
        const before = pa.get(platform) ?? new Set<string>();
        const after = pb.get(platform) ?? new Set<string>();
        const removed = [...before].filter(label => !after.has(label)).sort();
        const added = [...after].filter(label => !before.has(label)).sort();
        if (added.length && removed.length) out.push({ repositoryId, year, kind: 'runtime', from: removed.join(', '), to: added.join(', ') });
      }
      const major = (s: Snapshot, id: string) => {
        const majors = (s.frameworks.get(id) ?? []).map(majorVersion).filter((m): m is number => m !== null);
        return majors.length ? Math.max(...majors) : null;
      };
      for (const id of [...a.frameworks.keys()].filter(id => b.frameworks.has(id)).sort()) {
        const m1 = major(a, id);
        const m2 = major(b, id);
        const name = framework(id)?.name;
        if (name && m1 !== null && m2 !== null && m1 !== m2) out.push({ repositoryId, year, kind: 'framework', from: `${name} ${m1}`, to: `${name} ${m2}` });
      }
      if (b.frameworks.has('maui') && !b.frameworks.has('xamarin-forms') && (a.frameworks.has('xamarin-forms') || a.frameworks.has('xamarin'))) {
        out.push({ repositoryId, year, kind: 'framework', from: a.frameworks.has('xamarin-forms') ? 'Xamarin.Forms' : 'Xamarin', to: '.NET MAUI' });
      }
    }
  }
  return out.sort((x, y) => x.year - y.year || x.repositoryId - y.repositoryId || (x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : 0));
}

/** Classifies every commit once and indexes snapshots. */
export function buildContext(data: CompositionData): CompositionContext {
  const filesBySha = new Map<string, FileRow[]>();
  for (const file of data.files) {
    const list = filesBySha.get(file.sha);
    if (list) list.push(file); else filesBySha.set(file.sha, [file]);
  }
  const commits = new Map(data.lines.map(row => [row.sha, classifyCommit(row, filesBySha.get(row.sha) ?? [])]));
  const snapshots = new Map<string, Snapshot>();
  for (const row of data.snapshots) {
    snapshots.set(snapKey(row.repositoryId, row.year), {
      status: row.status === 'VERIFIED' ? 'verified' : row.status === 'PARTIAL' ? 'partial' : 'unavailable',
      frameworks: new Map(), runtimes: []
    });
  }
  for (const row of data.frameworks) {
    const map = snapshots.get(snapKey(row.repositoryId, row.year))?.frameworks;
    if (!map) continue;
    const specs = map.get(row.frameworkId) ?? [];
    if (row.versionSpec) specs.push(row.versionSpec);
    map.set(row.frameworkId, specs);
  }
  for (const row of data.runtimes) {
    const snapshot = snapshots.get(snapKey(row.repositoryId, row.year));
    const label = runtimeLabel(row.runtime);
    if (snapshot && label) snapshot.runtimes.push(label);
  }
  return { linesAvailable: data.linesAvailable, snapshotsAvailable: data.snapshotsAvailable, commits, snapshots, upgrades: upgradesOf(snapshots) };
}

export interface ScopeCommit { sha: string; repositoryIds: readonly number[]; date: string | null }

const repositoryOf = (ctx: CompositionContext, commit: ScopeCommit) =>
  ctx.commits.get(commit.sha)?.repositoryId ?? commit.repositoryIds[0] ?? null;

/**
 * `scope`: primary-author commits dated in the range. `coauthored`: co-author-only commits in the range.
 * `range` only filters upgrades by year; null keeps all years.
 */
export function composition(ctx: CompositionContext, scope: ScopeCommit[], coauthored: ScopeCommit[], range: DateRange | null): CodeComposition {
  const counts = { inScope: 0, measured: 0, partial: 0, unavailable: 0, missing: 0, merges: 0, bulkImports: 0 };
  const lines = { added: 0, deleted: 0, changed: 0 };
  const excluded = zeroExcluded();
  let unattributed = 0;
  const languages = new Map<string, LanguageLines>();
  const repositories = new Map<number, { commits: number; changed: number; languages: Map<string, { type: string; changed: number }> }>();
  const frameworks = new Map<string, { repos: Set<number>; commits: number; changed: number; first: number; last: number; versions: Set<string> }>();
  const pairs = new Map<string, [number, number]>();

  for (const commit of scope) {
    const c = ctx.commits.get(commit.sha);
    if (c?.merge) { counts.merges++; continue; }
    counts.inScope++;
    if (!c) counts.missing++;
    else if (c.status === 'unavailable') counts.unavailable++;
    else if (c.status === 'partial') counts.partial++;
    else counts.measured++;
    if (c?.bulk) counts.bulkImports++;
    const changed = c ? changedOf(c) : 0;
    for (const reason of REASONS) excluded[reason] += c?.excluded[reason] ?? 0;
    unattributed += c?.unattributed ?? 0;
    for (const [language, l] of c?.languages ?? []) {
      const entry = languages.get(language) ?? { language, type: l.type, added: 0, deleted: 0, changed: 0, share: null };
      entry.added += l.added; entry.deleted += l.deleted; entry.changed += l.added + l.deleted;
      languages.set(language, entry);
      lines.added += l.added; lines.deleted += l.deleted;
    }
    lines.changed += changed;
    const repo = repositoryOf(ctx, commit);
    if (repo === null) continue;
    const r = repositories.get(repo) ?? { commits: 0, changed: 0, languages: new Map() };
    r.commits++; r.changed += changed;
    for (const [language, l] of c?.languages ?? []) {
      const e = r.languages.get(language) ?? { type: l.type, changed: 0 };
      e.changed += l.added + l.deleted;
      r.languages.set(language, e);
    }
    repositories.set(repo, r);
    const year = commit.date ? Number(commit.date.slice(0, 4)) : null;
    if (year === null) continue;
    pairs.set(snapKey(repo, year), [repo, year]);
    const snapshot = ctx.snapshots.get(snapKey(repo, year));
    if (!snapshot) continue;
    for (const [id, specs] of snapshot.frameworks) {
      const e = frameworks.get(id) ?? { repos: new Set(), commits: 0, changed: 0, first: year, last: year, versions: new Set() };
      e.repos.add(repo); e.commits++; e.changed += changed;
      e.first = Math.min(e.first, year); e.last = Math.max(e.last, year);
      for (const spec of specs) e.versions.add(spec);
      frameworks.set(id, e);
    }
  }

  const available = ctx.linesAvailable;
  const usable = counts.measured + counts.partial;
  const status: CoverageStatus = !available ? 'unavailable' : counts.inScope === 0 ? 'verified'
    : usable === 0 ? 'unavailable' : counts.measured === counts.inScope ? 'verified' : 'partial';

  for (const entry of languages.values()) entry.share = lines.changed ? entry.changed / lines.changed : null;
  const languageList = [...languages.values()].sort((a, b) => b.changed - a.changed || (a.language < b.language ? -1 : 1));

  const frameworkList: FrameworkExposure[] = [];
  for (const [id, e] of frameworks) {
    const known = framework(id);
    if (!known) continue;
    frameworkList.push({ id, name: known.name, category: known.category, repositoryIds: [...e.repos].sort((a, b) => a - b),
      commits: e.commits, changed: e.changed, firstYear: e.first, lastYear: e.last, versions: [...e.versions].sort() });
  }
  frameworkList.sort((a, b) => b.commits - a.commits || b.changed - a.changed || (a.id < b.id ? -1 : 1));

  const runtimes = new Map<string, { platform: string; repos: Set<number>; first: number; last: number }>();
  let withSnapshot = 0;
  let allVerified = true;
  for (const [key, [repo, year]] of pairs) {
    const snapshot = ctx.snapshots.get(key);
    if (present(snapshot)) withSnapshot++;
    if (snapshot?.status !== 'verified') allVerified = false;
    if (!present(snapshot)) continue;
    for (const { label, platform } of snapshot.runtimes) {
      const e = runtimes.get(label) ?? { platform, repos: new Set(), first: year, last: year };
      e.repos.add(repo); e.first = Math.min(e.first, year); e.last = Math.max(e.last, year);
      runtimes.set(label, e);
    }
  }
  const runtimeList: RuntimeUse[] = [...runtimes].map(([runtime, e]) => ({ runtime, platform: e.platform,
    repositoryIds: [...e.repos].sort((a, b) => a - b), firstYear: e.first, lastYear: e.last }))
    .sort((a, b) => b.repositoryIds.length - a.repositoryIds.length || (a.runtime < b.runtime ? -1 : a.runtime > b.runtime ? 1 : 0));

  const fromYear = range ? Number(range.start.slice(0, 4)) : -Infinity;
  const toYear = range ? Number(range.end.slice(0, 4)) : Infinity;
  const upgrades = ctx.upgrades.filter(u => repositories.has(u.repositoryId) && u.year >= fromYear && u.year <= toYear);

  const coChanged = coauthored.reduce((sum, commit) => {
    const c = ctx.commits.get(commit.sha);
    return sum + (c && !c.merge ? changedOf(c) : 0);
  }, 0);
  const coCommits = coauthored.filter(commit => !ctx.commits.get(commit.sha)?.merge).length;

  return {
    rulesVersion: 2, status, commits: counts, lines, excluded, unattributed,
    coauthored: { commits: coCommits, changed: coChanged },
    languages: languageList,
    repositories: [...repositories].map(([repositoryId, r]) => {
      const ranked = [...r.languages].sort((a, b) => b[1].changed - a[1].changed || (a[0] < b[0] ? -1 : 1));
      const top = ranked.find(([, l]) => l.type === 'programming' && l.changed > 0);
      return { repositoryId, commits: r.commits, changed: r.changed, topLanguage: top?.[0] ?? null };
    }).sort((a, b) => b.changed - a.changed || b.commits - a.commits || a.repositoryId - b.repositoryId),
    frameworks: frameworkList,
    runtimes: runtimeList,
    upgrades,
    frameworkCoverage: {
      status: !ctx.snapshotsAvailable ? 'unavailable' : pairs.size === 0 ? 'verified' : withSnapshot === 0 ? 'unavailable' : allVerified ? 'verified' : 'partial',
      snapshots: withSnapshot, scoped: pairs.size
    }
  };
}

export function repositoryComposition(ctx: CompositionContext, repositoryId: number, scope: ScopeCommit[], coauthored: ScopeCommit[]): RepositoryComposition {
  const mine = (list: ScopeCommit[]) => list.filter(commit => repositoryOf(ctx, commit) === repositoryId);
  const own = mine(scope);
  const co = mine(coauthored);
  const years = [...new Set(own.map(commit => Number(commit.date!.slice(0, 4))))].sort((a, b) => a - b);
  const inYear = (list: ScopeCommit[], year: number) => list.filter(commit => commit.date!.startsWith(`${year}-`));
  const snapshots = [...ctx.snapshots].map(([key, s]) => ({ key, s, year: Number(key.split(':')[1]), repo: Number(key.split(':')[0]) }))
    .filter(x => x.repo === repositoryId && present(x.s)).sort((a, b) => a.year - b.year)
    .map(({ s, year }) => ({
      year, status: s.status,
      frameworks: [...s.frameworks].flatMap(([id, specs]) => {
        const known = framework(id);
        return known ? [{ id, name: known.name, versions: [...new Set(specs)].sort() }] : [];
      }).sort((a, b) => (a.id < b.id ? -1 : 1)),
      runtimes: [...new Set(s.runtimes.map(r => r.label))].sort()
    }));
  return {
    repositoryId,
    total: composition(ctx, own, co, null),
    byYear: years.map(year => ({ year, composition: composition(ctx, inYear(own, year), inYear(co, year), { start: `${year}-01-01`, end: `${year}-12-31` }) })),
    snapshots
  };
}

export function commitLines(ctx: CompositionContext, shas: string[]): CommitLines[] {
  return shas.map(sha => {
    const c = ctx.commits.get(sha);
    if (!c) return { sha, status: 'missing', added: null, deleted: null, counted: null, language: null, merge: false, bulkImport: false };
    if (c.status === 'unavailable') return { sha, status: 'unavailable', added: null, deleted: null, counted: null, language: null, merge: false, bulkImport: false };
    const ranked = [...c.languages].sort((a, b) => (b[1].added + b[1].deleted) - (a[1].added + a[1].deleted) || (a[0] < b[0] ? -1 : 1));
    const top = ranked.find(([, l]) => l.type === 'programming') ?? ranked[0];
    return { sha, status: c.status, added: c.added, deleted: c.deleted, counted: changedOf(c), language: top?.[0] ?? null,
      merge: c.merge, bulkImport: c.bulk };
  });
}
