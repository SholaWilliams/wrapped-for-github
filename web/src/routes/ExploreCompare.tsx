import { Suspense, use, useEffect } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { RepoName } from '../components/Stack.tsx';
import { api, repositoryNames } from '../lib/api.ts';
import type { ActivityKind, CoverageStatus, PeriodAnalytics, YearComparison } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { n, plural, recordFigure, shortDate, weekdays, zoneName } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import { percent, programmingLines, programmingTotal } from '../lib/stack.ts';
import type { CodeComposition } from '../lib/api.ts';
import '../styles/explore-b.css';

const KINDS: [ActivityKind, string][] = [
  ['authoredCommits', 'Authored commits'], ['coauthoredCommits', 'Co-authored commits'], ['pullRequests', 'Pull requests'],
  ['reviews', 'Reviews'], ['issues', 'Issues'], ['releases', 'Releases']
];
const MINUS = '−';
const CAP = 10;

/** +1,234, −56 or 0. Digits rounds the value first, so a change that rounds to nothing reads 0. */
function signed(value: number, digits = 0) {
  const fixed = Number(Math.abs(value).toFixed(digits));
  const text = digits ? fixed.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : n(fixed);
  return fixed === 0 ? '0' : `${value > 0 ? '+' : MINUS}${text}`;
}
const direction = (value: number) => value > 0 ? 'xb-up' : value < 0 ? 'xb-down' : 'xb-flat';

export default function ExploreCompare({ a, b }: { a: number; b: number }) {
  const years = use(api.years());
  useEffect(() => { if (a > b) navigate(`/explore/compare/${b}/${a}`, { replace: true }); }, [a, b]);
  if (a > b) return null;
  const valid = a !== b && years.includes(a) && years.includes(b);
  const go = (x: number, y: number) => navigate(`/explore/compare/${Math.min(x, y)}/${Math.max(x, y)}`);
  return (
    <div className="explore">
      <div className="explore-bar">
        <p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Compare</p>
      </div>
      <ExploreNav active="compare" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      {valid ? (
        <h1 className="xb-pair">
          <span className="sr">Comparing </span>
          <span className="xb-pair-year" style={yearStyle(a)}>{a}</span>
          <span className="sr"> with </span>
          <span className="xb-pair-year" style={yearStyle(b)}>{b}</span>
        </h1>
      ) : <h1 className="xb-title">Compare two years</h1>}
      <form className="xb-pickers" onSubmit={event => event.preventDefault()}>
        <label>Earlier year
          <select value={a} onChange={event => go(Number(event.target.value), b)}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label>Later year
          <select value={b} onChange={event => go(a, Number(event.target.value))}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </form>
      {valid ? (
        <Suspense fallback={<div className="skeleton" aria-busy="true" />}><Loaded a={a} b={b} /></Suspense>
      ) : (
        <p className="xb-message">{a === b ? 'Pick two different years to compare.' : 'The archive has no data for one of these years. Pick years from the lists.'}</p>
      )}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="stack-section" aria-label={title}>
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {children}
    </section>
  );
}

function Loaded({ a, b }: { a: number; b: number }) {
  const data = use(api.compare(a, b));
  return (
    <div className="explore-body stack-body">
      <div className="explore-main stack-main">
        <p className="xb-links">
          <Link href={`/story/${a}`} className="story-link">Read the {a} story</Link>
          <Link href={`/story/${b}`} className="story-link">Read the {b} story</Link>
        </p>
        <Basis data={data} />
        {data.earlier && data.later && data.changes && (
          <>
            <CalendarChanges data={data} />
            <ActivityChanges data={data} />
            <WeekdayChanges data={data} />
            <Suspense fallback={<p className="note">Loading repository names.</p>}><Trends changes={data.changes} /></Suspense>
            <Suspense fallback={null}><LanguageChanges a={a} b={b} /></Suspense>
          </>
        )}
      </div>
    </div>
  );
}

function Basis({ data }: { data: YearComparison }) {
  if (data.basis === 'unavailable') return <Unavailable data={data} />;
  const end = data.earlier!.period.end;
  return (
    <p className="coverage">
      {data.basis === 'full_years' ? 'Full years.'
        : `1 January to ${shortDate(end).replace(/ \d{4}$/, '')} in both years.`}
      {' '}Calendar figures are GitHub contributions. Activity and repository figures are records on {zoneName()} time.
    </p>
  );
}

/** The engine gives no reason. The later year's own observation window tells which case this is. */
function Unavailable({ data }: { data: YearComparison }) {
  const later = use(api.year(data.laterYear));
  const noLaterDay = later.period.calendar.state === 'unobserved';
  return (
    <p className="coverage">
      {noLaterDay ? `${data.laterYear} has no completed day yet.` : `${data.earlierYear} predates calendar reporting.`}
      {' '}The two years cannot be compared on the same days.
    </p>
  );
}

const OFF = 'Not verified';

function CalendarChanges({ data }: { data: YearComparison }) {
  const { earlier, later, changes } = data as { earlier: PeriodAnalytics; later: PeriodAnalytics; changes: NonNullable<YearComparison['changes']> };
  const c = changes.calendar;
  if (!c) return <Section title="Calendar changes"><p className="note">{OFF}. GitHub's calendar is not fully verified for one of these years.</p></Section>;
  const rows: [string, number | null, number | null, number | null, number][] = [
    ['Contributions', earlier.calendar.contributions, later.calendar.contributions, c.contributions, 0],
    ['Active days', earlier.calendar.activeDays, later.calendar.activeDays, c.activeDays, 0],
    ['Active months', earlier.calendar.activeMonths, later.calendar.activeMonths, c.activeMonths, 0],
    ['Average per active day', earlier.calendar.averagePerActiveDay, later.calendar.averagePerActiveDay, c.averagePerActiveDay, 1],
    ['Longest streak, days', earlier.calendar.longestStreak?.days ?? 0, later.calendar.longestStreak?.days ?? 0, c.longestStreakDays, 0]
  ];
  const plain = (v: number | null, d: number) => v === null ? OFF : d ? v.toFixed(d) : n(v);
  return (
    <Section title="Calendar changes" note="GitHub contributions on GitHub's dates.">
      <div className="table-scroll">
        <table className="data xb-changes">
          <caption className="sr">Calendar figures in {data.earlierYear} and {data.laterYear}, and the change</caption>
          <thead><tr><th scope="col">Measure</th><th scope="col" className="num">{data.earlierYear}</th><th scope="col" className="num">{data.laterYear}</th><th scope="col" className="num">Change</th></tr></thead>
          <tbody>
            {rows.map(([name, x, y, change, d]) => (
              <tr key={name}>
                <th scope="row">{name}</th><td className="num">{plain(x, d)}</td><td className="num">{plain(y, d)}</td>
                <td className={`num xb-signed ${change === null ? '' : direction(change)}`}>{change === null ? OFF : signed(change, d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function ActivityChanges({ data }: { data: YearComparison }) {
  const { earlier, later, changes } = data as { earlier: PeriodAnalytics; later: PeriodAnalytics; changes: NonNullable<YearComparison['changes']> };
  const status = (kind: ActivityKind): [CoverageStatus, CoverageStatus] => [earlier.coverage.activity[kind].status, later.coverage.activity[kind].status];
  return (
    <Section title="Activity changes" note={`Records on ${zoneName()} time. A change shows only when both years are verified for that kind.`}>
      <div className="table-scroll">
        <table className="data xb-changes">
          <caption className="sr">Records per kind in {data.earlierYear} and {data.laterYear}, and the change</caption>
          <thead><tr><th scope="col">Kind</th><th scope="col" className="num">{data.earlierYear}</th><th scope="col" className="num">{data.laterYear}</th><th scope="col" className="num">Change</th></tr></thead>
          <tbody>
            {KINDS.map(([kind, name]) => {
              const [s1, s2] = status(kind);
              const change = changes.activity[kind];
              const known = s1 === 'verified' && s2 === 'verified';
              return (
                <tr key={kind}>
                  <th scope="row"><i className="xb-swatch" style={{ background: `var(--k-${kind})` }} aria-hidden="true" />{name}</th>
                  <td className="num">{recordFigure(earlier.activity[kind], s1)}</td><td className="num">{recordFigure(later.activity[kind], s2)}</td>
                  <td className={`num xb-signed ${known ? direction(change) : ''}`}>{known ? signed(change) : OFF}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function WeekdayChanges({ data }: { data: YearComparison }) {
  const values = data.changes?.calendar?.weekdayContributions;
  if (!values) return null;
  const max = Math.max(1, ...values.map(Math.abs));
  const summary = values.map((v, i) => `${weekdays[i]} ${signed(v)}`).join(', ');
  return (
    <Section title="Weekday changes" note={`Change in GitHub contributions from ${data.earlierYear} to ${data.laterYear}. Bars to the right are gains. Bars to the left are losses.`}>
      <figure className="xb-diverge">
        <ol role="img" aria-label={`Change in contributions by weekday: ${summary}`}>
          {values.map((v, i) => (
            <li key={i} aria-hidden="true" className={direction(v)}>
              <span className="xb-day">{weekdays[i].slice(0, 3)}</span>
              <span className="xb-track"><i style={{ '--v': Math.abs(v) / max } as CSSProperties} /></span>
              <span className="num xb-val">{signed(v)}</span>
            </li>
          ))}
        </ol>
        <details className="as-table">
          <summary>Show as table</summary>
          <table>
            <caption className="sr">Change in contributions by weekday</caption>
            <thead><tr><th scope="col">Weekday</th><th scope="col" className="num">Change</th></tr></thead>
            <tbody>{values.map((v, i) => <tr key={i}><th scope="row">{weekdays[i]}</th><td className="num">{signed(v)}</td></tr>)}</tbody>
          </table>
        </details>
      </figure>
    </Section>
  );
}

type Trend = NonNullable<YearComparison['changes']>['repositories'][number];
const TRENDS: [Trend['trend'], string][] = [['emerging', 'Emerging'], ['increasing', 'Increasing'], ['unchanged', 'Unchanged'], ['declining', 'Declining']];
const TREND_NOTE: Record<Trend['trend'], string> = {
  emerging: 'No records in the earlier year.', increasing: 'More records than in the earlier year.',
  unchanged: 'The same number of records.', declining: 'Fewer records than in the earlier year.'
};

function Trends({ changes }: { changes: NonNullable<YearComparison['changes']> }) {
  const lists = TRENDS.map(([trend, title]) => {
    const rows = changes.repositories.filter(r => r.trend === trend).sort((x, y) => y.laterRecords - x.laterRecords || y.earlierRecords - x.earlierRecords);
    return { trend, title, rows, shown: rows.slice(0, CAP) };
  });
  const names = use(repositoryNames(lists.flatMap(l => l.shown.map(r => r.repositoryId))));
  return (
    <Section title="Repository trends" note={`By records on ${zoneName()} time. Each line shows the earlier year, then the later year.`}>
      <div className="xb-trends">
        {lists.map(({ trend, title, rows, shown }) => (
          <div key={trend}>
            <h3>{title} <span className="note num">{n(rows.length)}</span></h3>
            <p className="note">{TREND_NOTE[trend]}</p>
            {rows.length ? (
              <ul>
                {shown.map(r => (
                  <li key={r.repositoryId}>
                    <Link href={`/explore/repositories/${r.repositoryId}`}><RepoName name={names.get(r.repositoryId)} /></Link>
                    <span className="note num"> {n(r.earlierRecords)} to {n(r.laterRecords)}</span>
                  </li>
                ))}
                {rows.length > CAP && <li className="note">and {n(rows.length - CAP)} more</li>}
              </ul>
            ) : <p className="note">None.</p>}
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Lines changed per programming language (code composition, rules v2), as in the stories and the stack explorer.
 *  The engine's languageComposition is byte-based snapshots of current code, so it is not used here. */
function LanguageChanges({ a, b }: { a: number; b: number }) {
  const [earlier, later] = [use(api.compositionYear(a)), use(api.compositionYear(b))];
  const shares = (c: CodeComposition) => {
    const total = programmingTotal(c);
    return new Map(programmingLines(c).map(l => [l.language, total ? l.changed / total : 0]));
  };
  const [e, l] = [shares(earlier), shares(later)];
  if (!e.size || !l.size) return null;
  const rows = [...new Set([...e.keys(), ...l.keys()])]
    .map(language => ({ language, earlierShare: e.get(language) ?? 0, laterShare: l.get(language) ?? 0 }))
    .map(r => ({ ...r, shareChange: r.laterShare - r.earlierShare }))
    .sort((x, y) => Math.abs(y.shareChange) - Math.abs(x.shareChange)).slice(0, 8);
  const points = (share: number) => {
    const value = share * 100;
    return Math.abs(value) < 0.05 && value !== 0 ? `${value > 0 ? '+' : MINUS}<0.1` : signed(value, 1);
  };
  return (
    <Section title="Programming language changes" note="Share of lines changed in your commits, programming languages only. Bulk imports and excluded files are left out. The eight largest changes show.">
      <div className="table-scroll">
        <table className="data xb-changes">
          <caption className="sr">Programming language shares of lines changed in {a} and {b}</caption>
          <thead><tr><th scope="col">Language</th><th scope="col" className="num">{a}</th><th scope="col" className="num">{b}</th><th scope="col" className="num">Change, points</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.language}>
                <th scope="row">{r.language}</th><td className="num">{percent(r.earlierShare)}</td><td className="num">{percent(r.laterShare)}</td>
                <td className={`num xb-signed ${direction(r.shareChange)}`}>{points(r.shareChange)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
