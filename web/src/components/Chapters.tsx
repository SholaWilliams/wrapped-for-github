import { Suspense, use } from 'react';
import type { CSSProperties } from 'react';
import { api, repositoryNames } from '../lib/api.ts';
import type { ActivityKind, CalendarCell, CoverageStatus, PeriodAnalytics, RepositoryAnalytics, YearComparison } from '../lib/api.ts';
import { cellState, cellValue, fullDate, month, n, plural, recordFigure, shiftDay, shortDate, zoneName } from '../lib/format.ts';
import type { ShareCard } from '../lib/share-image.ts';
import { percent } from '../lib/stack.ts';
import { useSeen } from '../lib/motion.ts';
import { Link } from '../lib/router.tsx';
import { HourStrip, dayMarks } from './DayDetail.tsx';
import { RepoName } from './Stack.tsx';
import { Arrow, CountUp } from './Story.tsx';
import '../styles/story.css';

export { lagosDate } from '../lib/format.ts';

export function daysBetween(start: string, end: string) {
  const out: string[] = [];
  for (let d = start; d <= end; d = shiftDay(d, 1)) out.push(d);
  return out;
}

export const recordsNote = () => `Records on ${zoneName()} time, from repositories in this archive.`;

export function StreakChapter({ streak, title = 'Your longest streak' }: { streak: { start: string; end: string; days: number }; title?: string }) {
  return (
    <section id="streak" className="ch rise" aria-labelledby="streak-title">
      <h2 id="streak-title">{title}</h2>
      <p className="figure-big"><CountUp value={streak.days} /></p>
      <p className="lead">days in a row. From {fullDate(streak.start)} to {fullDate(streak.end)}, you contributed every day.</p>
      <Link className="button" href={`/day/${streak.start}`}>Open the first day<Arrow /></Link>
    </section>
  );
}

function DayStrip({ date }: { date: string }) {
  return <HourStrip marks={dayMarks(use(api.day(date)))} onDark />;
}

/** The black band: the busiest day by GitHub's calendar, with its hour strip in the archive's time zone. */
export function DayChapter({ day }: { day: { date: string; count: number } }) {
  return (
    <section id="day" className="ch ch-black on-black rise" aria-labelledby="day-title">
      <h2 id="day-title" className="day-date">{shortDate(day.date)}</h2>
      <p className="figure-big"><CountUp value={day.count} /></p>
      <p className="lead">{day.count === 1 ? 'contribution' : 'contributions'}. Your busiest day by GitHub's calendar.</p>
      <Suspense fallback={null}><DayStrip date={day.date} /></Suspense>
      <Link className="button" href={`/day/${day.date}`}>Open this day<Arrow /></Link>
    </section>
  );
}

export type MonthBar = { key: string; name: string; value: number | null; words: string; partial: boolean };

/** Monthly sums of the year's calendar cells. A month with no observed cell has no value. */
export function monthBars(year: number, cells: CalendarCell[]): MonthBar[] {
  return Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    const own = cells.filter(c => c.period.start.startsWith(key));
    const seen = own.filter(c => ['count', 'zero', 'partial'].includes(cellState(c, 'github')));
    const partial = own.some(c => cellState(c, 'github') === 'partial');
    const value = seen.length ? seen.reduce((sum, c) => sum + (cellValue(c, 'github') ?? 0), 0) : null;
    const unobserved = own.every(c => cellState(c, 'github') === 'unobserved');
    const words = value === null ? (unobserved ? 'Not yet observed' : 'Not verified')
      : `${plural(value, 'contribution')}${partial ? ' so far' : ''}`;
    return { key, name: month(key), value, words, partial };
  });
}

export function MonthChapter({ year, best, cells }: { year: number; best: { month: string; count: number }; cells: CalendarCell[] }) {
  const bars = monthBars(year, cells);
  const max = Math.max(1, ...bars.map(b => b.value ?? 0));
  const missing = bars.filter(b => b.value === null);
  const [ref, seen] = useSeen<HTMLDivElement>(0.5);
  return (
    <section id="month" className="ch rise" aria-labelledby="month-title">
      <h2 id="month-title" className="day-date">{month(best.month)}</h2>
      <p className="lead">{plural(best.count, 'contribution')} in {month(best.month)}, your busiest month.</p>
      <figure className="story-mbars">
        <div ref={ref} className={`story-mbars-row grows${seen ? ' seen' : ''}`}>
          {bars.map((b, i) => {
            const style = { '--v': (b.value ?? 0) / max, '--i': i } as CSSProperties;
            const inner = (
              <>
                <span className="story-mbar-value num" aria-hidden="true">{b.value === null ? '' : n(b.value)}</span>
                <span className={`story-mbar-fill${b.key === best.month ? ' top' : ''}`} aria-hidden="true" />
                <span className="story-mbar-name" aria-hidden="true">{b.name.slice(0, 3)}</span>
              </>
            );
            return b.value === null
              ? <span key={b.key} className="story-mbar" style={style} role="img" aria-label={`${b.name}: ${b.words}`}>{inner}</span>
              : <Link key={b.key} className="story-mbar" style={style} href={`/explore/analytics?period=${b.key}`} aria-label={`${b.name}: ${b.words}. Open the month.`}>{inner}</Link>;
          })}
        </div>
        {missing.length > 0 && <figcaption className="note">{missing[0].words}: {missing.map(b => b.name).join(', ')}.</figcaption>}
        <details className="as-table">
          <summary>Show as table</summary>
          <table>
            <caption className="sr">GitHub contributions by month</caption>
            <thead><tr><th scope="col">Month</th><th scope="col">Contributions</th></tr></thead>
            <tbody>{bars.map(b => <tr key={b.key}><th scope="row">{b.name}</th><td className="num">{b.value === null ? b.words : `${n(b.value)}${b.partial ? ' so far' : ''}`}</td></tr>)}</tbody>
          </table>
        </details>
      </figure>
      <p className="note">GitHub's calendar dates, as GitHub reports them.</p>
    </section>
  );
}

const RANK: Record<CoverageStatus, number> = { verified: 2, partial: 1, unavailable: 0 };
const weaker = (a: CoverageStatus, b: CoverageStatus) => (RANK[a] <= RANK[b] ? a : b);

const KIND_ROWS: { kind: ActivityKind; label: string }[] = [
  { kind: 'authoredCommits', label: 'Authored commits' }, { kind: 'coauthoredCommits', label: 'Co-authored commits' },
  { kind: 'pullRequests', label: 'Pull requests' }, { kind: 'reviews', label: 'Reviews' },
  { kind: 'issues', label: 'Issues' }, { kind: 'releases', label: 'Releases' }
];

export function WorkChapter({ period, year }: { period: PeriodAnalytics; year: number }) {
  const { activity, coverage } = period;
  const status = (k: ActivityKind) => coverage.activity[k].status;
  const rows = [
    { label: 'Commits', count: activity.contributedCommits, status: weaker(status('authoredCommits'), status('coauthoredCommits')) },
    ...KIND_ROWS.map(r => ({ label: r.label, count: activity[r.kind], status: status(r.kind) }))
  ];
  const partial = KIND_ROWS.map(r => coverage.activity[r.kind]).find(c => c.status === 'partial');
  return (
    <section id="work" className="ch rise" aria-labelledby="work-title">
      <h2 id="work-title">The work behind the squares</h2>
      <ul className="story-rows">
        {rows.map(r => (
          <li key={r.label}>
            <Link href={`/explore/analytics?period=${year}`}><span>{r.label}</span><span className="num">{recordFigure(r.count, r.status)}</span></Link>
          </li>
        ))}
      </ul>
      {partial && <p className="note">{partial.verifiedRepositories} of {partial.scopedRepositories} repositories fully checked.</p>}
      <p className="note">{recordsNote()}</p>
    </section>
  );
}

const TONES = ['var(--l4)', 'var(--l3)', 'var(--l2)', 'var(--l1)'];

function ProjectRows({ period }: { period: PeriodAnalytics }) {
  const top = period.repositories.slice(0, 8);
  const names = use(repositoryNames(top.map(r => r.repositoryId)));
  const rest = Math.max(0, 1 - top.reduce((s, r) => s + r.recordShare, 0));
  const parts = [...top.map((r, i) => ({ id: r.repositoryId, share: r.recordShare, tone: TONES[i % 4] })),
    ...(rest > 0.0005 ? [{ id: 0, share: rest, tone: 'var(--muted)' }] : [])];
  const summary = top.map(r => `${names.get(r.repositoryId)?.fullName ?? 'Unknown repository'} ${percent(r.recordShare)}`).join(', ');
  const [ref, seen] = useSeen<HTMLDivElement>(0.5);
  return (
    <>
      <figure className="story-share">
        <div ref={ref} className={`story-share-bar grows${seen ? ' seen' : ''}`} role="img" aria-label={`Share of records by repository: ${summary}${rest > 0.0005 ? `, other ${percent(rest)}` : ''}`}>
          {parts.map(p => <i key={p.id} style={{ '--s': p.share, background: p.tone } as CSSProperties} />)}
        </div>
        <details className="as-table">
          <summary>Show as table</summary>
          <table>
            <caption className="sr">Records by repository</caption>
            <thead><tr><th scope="col">Repository</th><th scope="col" className="num">Records</th><th scope="col" className="num">Share</th></tr></thead>
            <tbody>
              {top.map(r => <tr key={r.repositoryId}><th scope="row"><RepoName name={names.get(r.repositoryId)} /></th>
                <td className="num">{n(r.counts.totalRecords)}</td><td className="num">{percent(r.recordShare)}</td></tr>)}
              {rest > 0.0005 && <tr><th scope="row">Other</th><td className="num" /><td className="num">{percent(rest)}</td></tr>}
            </tbody>
          </table>
        </details>
      </figure>
      <ul className="story-rows story-rows--repos">
        {top.map((r, i) => (
          <li key={r.repositoryId}>
            <Link href={`/explore/repositories/${r.repositoryId}`}>
              <span><i className="story-swatch" style={{ background: TONES[i % 4] }} /><RepoName name={names.get(r.repositoryId)} /></span>
              <span className="num">{plural(r.counts.totalRecords, 'record')}, {percent(r.recordShare)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ProjectsChapter({ period }: { period: PeriodAnalytics }) {
  return (
    <section id="projects" className="ch rise" aria-labelledby="projects-title">
      <h2 id="projects-title">Where the work went</h2>
      <p className="lead">{plural(period.repositoryCount, 'repository', 'repositories')} had records this year.</p>
      <Suspense fallback={null}><ProjectRows period={period} /></Suspense>
      <p className="note">{recordsNote()}</p>
    </section>
  );
}

export function NewChapter({ year, repos }: { year: number; repos: RepositoryAnalytics[] }) {
  return (
    <section id="new" className="ch rise" aria-labelledby="new-title">
      <h2 id="new-title">New this year</h2>
      <p className="figure-big"><CountUp value={repos.length} /></p>
      <p className="lead">{repos.length === 1 ? 'project began' : 'projects began'} in {year}.</p>
      <p className="story-names">
        {repos.map(r => <Link key={r.id} href={`/explore/repositories/${r.id}`}><RepoName name={r} /></Link>)}
      </p>
      <p className="note">First recorded activity in this archive, on {zoneName()} dates.</p>
    </section>
  );
}

const signed = (v: number) => (v > 0 ? `+${n(v)}` : v < 0 ? `−${n(-v)}` : 'No change in');

export function ThenNow({ year, cmp }: { year: number; cmp: YearComparison }) {
  const cal = cmp.changes!.calendar;
  const matched = cmp.basis === 'matched_through_month_day' && cmp.later;
  const line = (v: number, unit: string) => v === 0 ? `No change in ${unit}` : `${signed(v)} ${unit}`;
  return (
    <section id="then" className="ch rise" aria-labelledby="then-title">
      <h2 id="then-title">Then and now</h2>
      <p className="story-pair">
        <span className="num story-pair-old">{year - 1}</span><span className="num story-pair-new">{year}</span>
      </p>
      {cal ? (
        <ul className="story-rows">
          <li><span>{line(cal.contributions, 'GitHub contributions')}</span></li>
          <li><span>{line(cal.activeDays, 'active days')}</span></li>
          <li><span>{line(cal.longestStreakDays, 'days of longest streak')}</span></li>
        </ul>
      ) : <p className="lead">Calendar not verified for both periods.</p>}
      {matched && <p className="note">Both years compared from 1 January to {shortDate(cmp.later!.period.end).replace(/ \d{4}$/, '')}.</p>}
      <Link className="button" href={`/explore/compare/${year - 1}/${year}`}>Compare in detail<Arrow /></Link>
    </section>
  );
}

/** Share card repositories: names of the repositories with records, privacy flag from visibility. */
export function useCardRepositories(ids: number[]): ShareCard['repositories'] {
  const names = use(repositoryNames(ids));
  return ids.flatMap(id => { const r = names.get(id); return r ? [{ name: r.fullName, private: r.visibility.toLowerCase() === 'private' }] : []; });
}

export function Finale({ title }: { title: string }) {
  return <h2 className="sr">{title}</h2>;
}
