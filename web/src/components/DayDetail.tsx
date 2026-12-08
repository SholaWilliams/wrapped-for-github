import { Suspense, use } from 'react';
import type { ActivityKind, CalendarCell, CommitLines, CommitRecord, DailyAnalytics, ObjectActivityRecord, RepositoryName } from '../lib/api.ts';
import { api, repositoryNames } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import { cellState, cellWords, fullDate, lagosHour, lagosTime, n, plural, recordFigure, zoneName } from '../lib/format.ts';

const KINDS: { kind: ActivityKind; label: string }[] = [
  { kind: 'authoredCommits', label: 'Authored commits' },
  { kind: 'coauthoredCommits', label: 'Co-authored commits' },
  { kind: 'pullRequests', label: 'Pull requests' },
  { kind: 'reviews', label: 'Reviews' },
  { kind: 'issues', label: 'Issues' },
  { kind: 'releases', label: 'Releases' }
];
const OBJECT_LABEL = { pullRequests: 'Pull request', reviews: 'Review', issues: 'Issue', releases: 'Release' };

type Mark = { kind: ActivityKind; utc: string };
const commitKind = (commit: CommitRecord): ActivityKind => (commit.isPrimaryAuthor ? 'authoredCommits' : 'coauthoredCommits');

/** Every record of the day as an instant and a kind, for the hour strip. */
export function dayMarks(day: DailyAnalytics): Mark[] {
  return [
    ...day.commits.filter(c => c.authoredUtc).map(c => ({ kind: commitKind(c), utc: c.authoredUtc! })),
    ...[...day.pullRequests, ...day.reviews, ...day.issues, ...day.releases].map(o => ({ kind: o.kind, utc: o.occurredUtc }))
  ];
}

/** 24 hours in the archive's time zone, one 2px tick per record in its kind colour, with direct labels per kind. */
export function HourStrip({ marks, onDark = false }: { marks: Mark[]; onDark?: boolean }) {
  const present = KINDS.filter(k => marks.some(m => m.kind === k.kind));
  const minute = (utc: string) => lagosHour(utc) * 60 + Number(lagosTime(utc).slice(3));
  return (
    <figure className={`hours${onDark ? ' hours--dark' : ''}`}>
      <svg viewBox="0 0 1440 40" preserveAspectRatio="none" role="img"
        aria-label={`${plural(marks.length, 'record')} across the day, ${zoneName()} time`}>
        <rect className="hours-ground" x="0" y="0" width="1440" height="40" />
        {marks.map((m, i) => <rect key={i} x={minute(m.utc) - 1} y="4" width="3" height="32" fill={`var(--k-${m.kind})`} />)}
      </svg>
      <div className="hours-axis" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
      <figcaption>
        <ul className="hours-key">
          {present.map(k => <li key={k.kind}><i style={{ background: `var(--k-${k.kind})` }} />{k.label} {n(marks.filter(m => m.kind === k.kind).length)}</li>)}
        </ul>
        <span className="note">{zoneName()} time</span>
      </figcaption>
    </figure>
  );
}

function repoCell(ids: readonly number[], names: Map<number, RepositoryName>) {
  return ids.map(id => names.get(id)).map((repo, i) => repo
    ? <span key={i}>{repo.fullName}{repo.visibility.toLowerCase() === 'private' && <span className="private"> Private</span>}</span>
    : <span key={i}>Unknown repository</span>);
}

// A failed line lookup must not break the drawer, so the failure becomes "no line data". The promise stays stable for use().
const lineLookups = new Map<string, Promise<Map<string, CommitLines>>>();
const commitLines = (date: string) => {
  let entry = lineLookups.get(date);
  if (!entry) {
    entry = api.compositionDay(date).then(rows => new Map(rows.map(r => [r.sha, r])), () => new Map<string, CommitLines>());
    lineLookups.set(date, entry);
  }
  return entry;
};

export function RecordTable({ day, names }: { day: DailyAnalytics; names: Map<number, RepositoryName> }) {
  const lines = use(commitLines(day.period.start));
  // Commits authored that day, plus commits only committed that day (role "Committer").
  const authored = new Set(day.commits.map(c => c.id));
  const commits = [
    ...day.commits.map(c => ({ c, time: c.authoredUtc, role: c.isPrimaryAuthor ? 'Author' : 'Co-author' })),
    ...day.commitsAsCommitter.filter(c => !authored.has(c.id)).map(c => ({ c, time: c.committedUtc, role: 'Committer' }))
  ];
  const objects: ObjectActivityRecord[] = [...day.pullRequests, ...day.reviews, ...day.issues, ...day.releases];
  if (!commits.length && !objects.length) return null;
  return (
    <table className="records">
      <caption className="sr">Records on {fullDate(day.period.start)}, {zoneName()} time</caption>
      <thead><tr><th scope="col">Time</th><th scope="col">Record</th><th scope="col">Repository</th></tr></thead>
      <tbody>
        {commits.map(({ c, time, role }) => {
          const repo = names.get(c.repositoryIds[0]);
          const l = lines.get(c.id);
          const measured = l && (l.status === 'verified' || l.status === 'partial') && l.added !== null && l.deleted !== null;
          return (
            <tr key={`${c.id}-${role}`}>
              <td className="num">{time ? lagosTime(time) : 'No timestamp'}</td>
              <td>
                Commit{' '}
                {repo ? <a className="num" href={`https://github.com/${repo.fullName}/commit/${c.id}`} target="_blank" rel="noopener noreferrer">
                  {c.id.slice(0, 7)}<span className="sr"> (opens GitHub)</span></a> : <span className="num">{c.id.slice(0, 7)}</span>}
                <span className="role"> {role}</span>
                {measured && <span className="lines num">+{n(l.added!)} −{n(l.deleted!)}{l.language && ` · ${l.language}`}</span>}
              </td>
              <td>{repoCell(c.repositoryIds, names)}</td>
            </tr>
          );
        })}
        {objects.map(o => (
          <tr key={o.id}>
            <td className="num">{lagosTime(o.occurredUtc)}</td>
            <td>{OBJECT_LABEL[o.kind]}</td>
            <td>{repoCell(o.repositoryIds, names)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DayRecords({ date }: { date: string }) {
  const day = use(api.day(date));
  const names = use(repositoryNames(day.involvedRepositoryIds));
  const coverage = day.coverage.activity;
  const github = day.contributionCalendarCount;
  const records = day.activity.totalRecords;
  return (
    <>
      <dl className="figure-lines">
        {KINDS.map(({ kind, label }) => (
          <div key={kind} className={day.activity[kind] || coverage[kind].status !== 'verified' ? '' : 'none'}>
            <dt>{label}</dt><dd className="num">{recordFigure(day.activity[kind], coverage[kind].status)}</dd>
          </div>
        ))}
      </dl>
      {github !== null && github !== records && (
        <p className="note">GitHub counts its own calendar date. Records use {zoneName()} time, so a record near midnight can fall on another date.</p>
      )}
      {records > 0 ? <HourStrip marks={dayMarks(day)} /> : <p className="note">No records on this day.</p>}
      <RecordTable day={day} names={names} />
      <p className="note">Records on {zoneName()} time, from repositories in this archive. Pull request and issue titles are not exposed by the archive yet.</p>
    </>
  );
}

/** Drawer body: the heading and state render at once from the cell; records load below. */
export function DayDetail({ date, cell, onStep, onClose }: {
  date: string; cell: CalendarCell; onStep: (step: -1 | 1) => void; onClose?: () => void;
}) {
  const unobserved = cellState(cell, 'github') === 'unobserved';
  const github = cell.contributionCalendarCount;
  return (
    <div className="day">
      <header className="day-head">
        <h2 id="day-title">{fullDate(date)}</h2>
        {onClose && <button type="button" className="close" onClick={onClose} aria-label="Close day details">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2" /></svg>
        </button>}
      </header>
      <div className="day-figure">
        <p className="day-count num">{github === null ? '—' : n(github)}</p>
        <p>{unobserved ? 'This date is after the archive was sealed.' : cellState(cell, 'github') === 'unavailable'
          ? "GitHub's calendar is not verified for this date." : cellState(cell, 'github') === 'partial'
          ? `GitHub contributions so far. Observed until the archive was sealed.` : 'GitHub contributions'}</p>
      </div>
      <h3 className="day-sub">Records on {zoneName()} time <span className="note">· {cellWords(cell, 'lagos')}</span></h3>
      {!unobserved && <Suspense fallback={<div className="day-skeleton" aria-busy="true"><span /><span /><span /></div>}>
        <DayRecords date={date} />
      </Suspense>}
      <p><Link href={`/day/${date}`}>Open Daily Wrapped</Link></p>
      <nav className="day-steps" aria-label="Day">
        <button type="button" className="step" onClick={() => onStep(-1)}>Previous day</button>
        <button type="button" className="step" onClick={() => onStep(1)}>Next day</button>
      </nav>
    </div>
  );
}
