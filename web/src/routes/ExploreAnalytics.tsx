import { Suspense, use, useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { LanguageBar, RepoName } from '../components/Stack.tsx';
import { api, repositoryNames } from '../lib/api.ts';
import type { ActivityKind, CodeComposition, PeriodAnalytics } from '../lib/api.ts';
import { yearColour, yearStyle } from '../lib/calendar.ts';
import { month as monthName, n, plural, recordFigure, shortDate, fullDate, weekdays, zoneName } from '../lib/format.ts';
import { Link, setSearch, useSearch } from '../lib/router.tsx';
import { OTHER, percent, programmingShares } from '../lib/stack.ts';
import '../styles/explore-b.css';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KINDS: [ActivityKind, string][] = [
  ['authoredCommits', 'Authored commits'], ['coauthoredCommits', 'Co-authored commits'], ['pullRequests', 'Pull requests'],
  ['reviews', 'Reviews'], ['issues', 'Issues'], ['releases', 'Releases']
];
const pad = (value: number) => String(value).padStart(2, '0');

type Period = { key: string; year: number | null; month: number | null };
const ALL: Period = { key: 'all', year: null, month: null };

/** null means the URL value is not a period. */
function parsePeriod(param: string | null, years: number[]): Period | null {
  if (param === null || param === 'all') return ALL;
  const match = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(param);
  if (!match || !years.includes(Number(match[1]))) return null;
  return { key: param, year: Number(match[1]), month: match[2] ? Number(match[2]) : null };
}

const label = (p: Period) => p.month ? `${monthName(`${p.year}-${pad(p.month)}`)} ${p.year}` : p.year ? String(p.year) : 'all time';
const href = (key: string) => key === 'all' ? '/explore/analytics' : `/explore/analytics?period=${key}`;

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="stack-section" aria-label={title}>
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {children}
    </section>
  );
}

export default function ExploreAnalytics() {
  const years = use(api.years());
  const param = useSearch('period');
  const parsed = parsePeriod(param, years);
  const period = parsed ?? ALL;
  useEffect(() => { if (!parsed) setSearch('period', null); }, [parsed]);
  return (
    <div className="explore" style={period.year ? yearStyle(period.year) : undefined}>
      <div className="explore-bar">
        <p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Analytics</p>
        {period.year && <Link href={`/story/${period.year}`} className="story-link">Read the {period.year} story</Link>}
      </div>
      <ExploreNav active="analytics" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      <h1 className="xb-title">Analytics, {label(period)}</h1>
      <nav className="year-rail" aria-label="Period">
        <Link href={href('all')} className="all" aria-current={period.key === 'all' ? 'page' : undefined}>All time</Link>
        {years.map(y => (
          <Link key={y} href={href(String(y))} className="num" style={yearStyle(y)} aria-current={period.year === y ? 'page' : undefined}>{y}</Link>
        ))}
      </nav>
      <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
        <Loaded period={period} />
      </Suspense>
    </div>
  );
}

function Loaded({ period }: { period: Period }) {
  const { year, month } = period;
  const yearData = year ? use(api.year(year)) : null;
  const dataP = year === null ? api.allTime() : month ? api.month(year, month) : api.year(year);
  const compP = year === null ? api.compositionAllTime() : month ? api.compositionMonth(year, month) : api.compositionYear(year);
  const data = use(dataP);
  const comp = use(compP);
  // Months after the observed cutoff are not offered.
  const through = yearData ? yearData.period.calendar.throughDate ?? yearData.period.records.throughDate : null;
  const offered = (m: number) => !through || `${year}-${pad(m)}-01` <= through;
  const tooLate = Boolean(year && month && !offered(month));
  useEffect(() => { if (tooLate) setSearch('period', null); }, [tooLate]);
  if (tooLate) return null;

  return (
    <div className="explore-body stack-body">
      <div className="explore-main stack-main">
        {year && (
          <nav className="xb-months" aria-label={`Months of ${year}`}>
            <Link href={href(String(year))} aria-current={month ? undefined : 'page'}>Whole year</Link>
            {SHORT_MONTHS.map((name, i) => offered(i + 1) && (
              <Link key={name} href={href(`${year}-${pad(i + 1)}`)} aria-current={month === i + 1 ? 'page' : undefined}
                aria-label={monthName(`${year}-${pad(i + 1)}`)}>{name}</Link>
            ))}
          </nav>
        )}
        <CalendarPanel data={data} period={period} />
        <WeekdayPanel data={data} />
        <KindPanel data={data} />
        <RepositoryPanel data={data} />
        <LanguagePanel comp={comp} period={period} />
      </div>
    </div>
  );
}

function Metric({ name, children, big = false }: { name: string; children: ReactNode; big?: boolean }) {
  return <div className="xb-metric"><dt>{name}</dt><dd className={big ? 'xb-big num' : undefined}>{children}</dd></div>;
}

function CalendarPanel({ data, period }: { data: PeriodAnalytics; period: Period }) {
  const c = data.calendar;
  const { state, throughDate } = data.period.calendar;
  if (state === 'unobserved') {
    return <Section title="GitHub contributions"><p className="note">Not yet observed. GitHub's calendar has no days for this period yet.</p></Section>;
  }
  const note = c.status === 'unavailable' ? 'Not verified.'
    : state === 'partial' && throughDate ? `So far, through ${shortDate(throughDate)}.` : null;
  const off = c.status === 'unavailable';
  const figure = <T,>(value: T | null, format: (v: T) => ReactNode): ReactNode => off ? 'Not verified' : value === null ? 'None' : format(value);
  return (
    <Section title="GitHub contributions" note={<>GitHub's own calendar counts on GitHub's dates. {note}</>}>
      <dl className="xb-metrics">
        <Metric name="Contributions" big>{figure(c.contributions, n)}</Metric>
        <Metric name="Active days" big>{figure(c.activeDays, n)}</Metric>
        <Metric name="Active months" big>{figure(c.activeMonths, n)}</Metric>
        <Metric name="Average per active day" big>{figure(c.averagePerActiveDay, v => v.toFixed(1))}</Metric>
        <Metric name="Longest streak">
          {figure(c.longestStreak, s => <>{plural(s.days, 'day')}<span className="note"> {shortDate(s.start)} to {shortDate(s.end)}</span></>)}
        </Metric>
        <Metric name="Busiest day">
          {figure(c.mostActiveDay, d => <><Link href={`/day/${d.date}`}>{fullDate(d.date)}</Link><span className="note"> {plural(d.count, 'contribution')}</span></>)}
        </Metric>
        {!period.month && (
          <Metric name="Busiest month">
            {figure(c.mostActiveMonth, m => <><Link href={href(m.month)}>{monthName(m.month)} {m.month.slice(0, 4)}</Link><span className="note"> {plural(m.count, 'contribution')}</span></>)}
          </Metric>
        )}
        <Metric name="Busiest weekday">
          {figure(c.mostActiveWeekday, w => <>{weekdays[w.weekday]}<span className="note"> {plural(w.count, 'contribution')}</span></>)}
        </Metric>
      </dl>
    </Section>
  );
}

function WeekdayPanel({ data }: { data: PeriodAnalytics }) {
  const values = data.calendar.weekdayContributions;
  if (!values || data.calendar.status === 'unavailable' || data.period.calendar.state === 'unobserved') return null;
  const max = Math.max(1, ...values);
  const summary = values.map((v, i) => `${weekdays[i]} ${n(v)}`).join(', ');
  return (
    <Section title="Weekdays" note="GitHub contributions by day of the week.">
      <figure className="xb-days">
        <div className="xb-days-bars" role="img" aria-label={`Contributions by weekday: ${summary}`}>
          {values.map((v, i) => (
            <div key={i} aria-hidden="true">
              <span className="num">{n(v)}</span>
              <i style={{ '--v': v / max } as CSSProperties} />
              <span>{weekdays[i].slice(0, 3)}</span>
            </div>
          ))}
        </div>
        <details className="as-table">
          <summary>Show as table</summary>
          <table>
            <caption className="sr">Contributions by weekday</caption>
            <thead><tr><th scope="col">Weekday</th><th scope="col" className="num">Contributions</th></tr></thead>
            <tbody>{values.map((v, i) => <tr key={i}><th scope="row">{weekdays[i]}</th><td className="num">{n(v)}</td></tr>)}</tbody>
          </table>
        </details>
      </figure>
    </Section>
  );
}

function KindPanel({ data }: { data: PeriodAnalytics }) {
  const { state, throughDate } = data.period.records;
  const unobserved = state === 'unobserved';
  return (
    <Section title={`Records on ${zoneName()} time`} note={<>Stored records counted by their {zoneName()} date. They are not added to GitHub's calendar counts.
      {state === 'partial' && throughDate ? ` So far, through ${shortDate(throughDate)}.` : ''}</>}>
      <ul className="xb-kinds">
        {KINDS.map(([kind, name]) => (
          <li key={kind}>
            <i style={{ background: `var(--k-${kind})` }} aria-hidden="true" />
            <span>{name}</span>
            <span className="xb-figure num">{unobserved ? 'Not yet observed' : recordFigure(data.activity[kind], data.coverage.activity[kind].status)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function RepositoryPanel({ data }: { data: PeriodAnalytics }) {
  const [all, setAll] = useState(false);
  const rows = [...data.repositories].sort((a, b) => b.counts.totalRecords - a.counts.totalRecords);
  if (!rows.length) {
    return <Section title="Repositories"><p className="note">{data.period.records.state === 'unobserved' ? 'Not yet observed.' : 'No repository records in this period.'}</p></Section>;
  }
  const shown = all ? rows : rows.slice(0, 15);
  return (
    <Section title="Repositories" note={`Share of the period's records, by repository. ${plural(rows.length, 'repository', 'repositories')} had records.`}>
      <Suspense fallback={<p className="note">Loading repository names.</p>}>
        <RepositoryBody rows={rows} shown={shown} />
      </Suspense>
      {rows.length > 15 && (
        <button type="button" className="xb-more" onClick={() => setAll(!all)}>{all ? 'Show the top 15' : `Show all ${n(rows.length)}`}</button>
      )}
    </Section>
  );
}

function RepositoryBody({ rows, shown }: { rows: PeriodAnalytics['repositories']; shown: PeriodAnalytics['repositories'] }) {
  const names = use(repositoryNames(shown.map(r => r.repositoryId)));
  const top = rows.slice(0, 8);
  const rest = rows.slice(8);
  const segments = [
    ...top.map((r, i) => ({ key: String(r.repositoryId), name: names.get(r.repositoryId), word: '', share: r.recordShare, colour: yearColour(2019 + i).field })),
    ...(rest.length ? [{ key: 'other', name: undefined, word: `Other, ${plural(rest.length, 'repository', 'repositories')}`, share: rest.reduce((s, r) => s + r.recordShare, 0), colour: OTHER }] : [])
  ];
  const summary = segments.map(s => `${s.name?.fullName ?? s.word ?? 'Unknown repository'} ${percent(s.share)}`).join(', ');
  return (
    <>
      <figure className="lang">
        <div className="lang-bar" role="img" aria-label={`Share of records by repository: ${summary}`}>
          {segments.map(s => <i key={s.key} style={{ '--s': s.share, background: s.colour } as CSSProperties} />)}
        </div>
        <ul className="lang-legend">
          {segments.map(s => (
            <li key={s.key}><i style={{ background: s.colour }} />{s.word || <RepoName name={s.name} />} <span className="num">{percent(s.share)}</span></li>
          ))}
        </ul>
      </figure>
      <div className="table-scroll">
        <table className="data">
          <caption className="sr">Repositories by records and share of the period</caption>
          <thead><tr><th scope="col">Repository</th><th scope="col" className="num">Records</th><th scope="col" className="num">Share</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.repositoryId}>
                <th scope="row"><Link href={`/explore/repositories/${r.repositoryId}`}><RepoName name={names.get(r.repositoryId)} /></Link></th>
                <td className="num">{n(r.counts.totalRecords)}</td><td className="num">{percent(r.recordShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const STATUS_WORD = { verified: 'verified', partial: 'partial', unavailable: 'not verified' } as const;

function LanguagePanel({ comp, period }: { comp: CodeComposition; period: Period }) {
  const shares = programmingShares(comp);
  const { commits, lines } = comp;
  return (
    <Section title="Programming languages" note="Lines changed in your own commits, programming languages only. Bulk imports and excluded files are left out.">
      <p className="coverage">
        Lines: {STATUS_WORD[comp.status]}.
        {comp.status !== 'verified' && ` ${n(commits.measured + commits.partial)} of ${n(commits.inScope)} commits measured.`}
        {comp.status !== 'unavailable' && ` ${n(lines.changed)} lines changed, ${n(lines.added)} added and ${n(lines.deleted)} deleted.`}
      </p>
      {shares.length ? <LanguageBar shares={shares} caption={`Programming languages by lines changed, ${label(period)}`} /> : <p className="note">No counted programming lines in this period.</p>}
      {period.month === null && <p className="note"><Link href={period.year ? `/explore/stack?period=${period.year}` : '/explore/stack'}>See the full stack for this period</Link></p>}
    </Section>
  );
}
