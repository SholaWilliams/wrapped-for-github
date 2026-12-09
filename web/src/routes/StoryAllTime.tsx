import { Suspense, use, useMemo } from 'react';
import type { CSSProperties } from 'react';
import { DayChapter, Finale, recordsNote, StreakChapter, daysBetween, lagosDate, useCardRepositories } from '../components/Chapters.tsx';
import { SaveImage } from '../components/SaveImage.tsx';
import { LanguageBar, RepoName } from '../components/Stack.tsx';
import { Monument } from '../components/Monument.tsx';
import { ArchiveWall, Arrow, ClosingFooter, CountUp } from '../components/Story.tsx';
import { api } from '../lib/api.ts';
import type { ActivityKind, CalendarCell, CodeComposition, PeriodAnalytics, RepositoryAnalytics } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { lagosTime, n, plural, recordFigure, sealed, shortDate, zoneName } from '../lib/format.ts';
import { useMedia, useSeen } from '../lib/motion.ts';
import { useChapters } from '../lib/paging.ts';
import type { ShareCard } from '../lib/share-image.ts';
import { languageColour, mainFrameworks, programmingShares, programmingTotal } from '../lib/stack.ts';
import { Link } from '../lib/router.tsx';
import { YearIndex } from './Landing.tsx';
import '../styles/story.css';

/** One bar per year in its field colour, one axis from zero, direct labels. The partial year says "So far". */
function GrowthBars({ years, periods }: { years: number[]; periods: PeriodAnalytics[] }) {
  const values = periods.map(p => p.calendar.contributions);
  const max = Math.max(1, ...values.map(v => v ?? 0));
  const [ref, seen] = useSeen<HTMLDivElement>(0.5);
  return (
    <figure className="growth">
      <div ref={ref} className={`growth-bars grows${seen ? ' seen' : ''}`}>
        {years.map((year, i) => (
          <div key={year} className="gbar" style={{ ...yearStyle(year), '--v': (values[i] ?? 0) / max, '--i': i } as CSSProperties}>
            <span className="gbar-value num">{values[i] === null ? 'Not verified' : n(values[i]!)}
              {periods[i].calendar.status === 'partial' && <span className="gbar-note"> So far</span>}</span>
            <span className="gbar-fill" />
            <Link className="gbar-year num" href={`/story/${year}`}>{year}</Link>
          </div>
        ))}
      </div>
      <details className="as-table">
        <summary>Show as table</summary>
        <table>
          <caption className="sr">GitHub contributions per year</caption>
          <thead><tr><th scope="col">Year</th><th scope="col">Contributions</th><th scope="col">Coverage</th></tr></thead>
          <tbody>{years.map((year, i) => (
            <tr key={year}><th scope="row" className="num">{year}</th><td className="num">{values[i] === null ? 'Not verified' : n(values[i]!)}</td>
              <td>{periods[i].calendar.status === 'partial' ? `So far, through ${shortDate(periods[i].calendar.observedThroughDate!)}` : 'Full year'}</td></tr>
          ))}</tbody>
        </table>
      </details>
    </figure>
  );
}

/** One compact language bar per year, then a square per framework and year, sized by commits in repositories that used it. */
function StackOverTime({ years, compositions, total }: { years: number[]; compositions: CodeComposition[]; total: CodeComposition }) {
  const rows = years.map((year, i) => ({ year, c: compositions[i] })).filter(r => programmingTotal(r.c) > 0);
  const frameworks = mainFrameworks(total).slice().sort((a, b) => b.commits - a.commits).slice(0, 8);
  const commits = (id: string, i: number) => compositions[i].frameworks.find(f => f.id === id)?.commits ?? 0;
  const max = Math.max(1, ...frameworks.flatMap(f => years.map((_, i) => commits(f.id, i))));
  const size = (count: number) => Math.max(6, Math.round(28 * Math.sqrt(count / max)));
  return (
    <>
      <ol className="multiples" aria-label="Programming languages by lines changed, per year">
        {rows.map(({ year, c }) => (
          <li key={year}>
            <Link className="num" href={`/story/${year}`}>{year}</Link>
            <LanguageBar compact shares={programmingShares(c)} caption={`${year} programming languages by lines changed`} />
            <span className="num">{n(c.lines.changed)}</span>
          </li>
        ))}
      </ol>
      <ul className="lang-legend">
        {[...new Set(rows.flatMap(r => programmingShares(r.c).map(x => x.language)))].map(l => (
          <li key={l}><i style={{ background: languageColour(l) }} />{l}</li>
        ))}
      </ul>
      <p className="note">Lines changed in your commits, per year. Bars show programming languages only.</p>
      <figure className="timeline-figure">
        <div className="timeline-frame">
          <div className="timeline" style={{ '--years': years.length } as CSSProperties}>
            <div className="tl-row tl-head" aria-hidden="true">
              <span />
              {years.map(y => <span key={y} className="tl-year num">{y}</span>)}
            </div>
            {frameworks.map(f => (
              <div key={f.id} className="tl-row">
                <span className="tl-name">{f.name}</span>
                {years.map((y, i) => {
                  const count = commits(f.id, i);
                  return (
                    <span key={y} className="tl-cell">
                      {count > 0 && <i role="img" style={{ width: size(count), height: size(count) }}
                        aria-label={`${f.name}, ${y}: ${plural(count, 'commit')} in repositories that used it`} />}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <figcaption className="note">Square area follows commits in repositories that used the framework. It does not count commits that touched it.</figcaption>
        <details className="as-table">
          <summary>Show as table</summary>
          <div className="table-scroll">
            <table>
              <caption className="sr">Commits in repositories that used each framework, per year</caption>
              <thead><tr><th scope="col">Framework</th>{years.map(y => <th key={y} scope="col" className="num">{y}</th>)}</tr></thead>
              <tbody>{frameworks.map(f => (
                <tr key={f.id}><th scope="row">{f.name}</th>{years.map((y, i) => <td key={y} className="num">{commits(f.id, i) || ''}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      </figure>
    </>
  );
}

const KINDS: { kind: ActivityKind; label: string }[] = [
  { kind: 'authoredCommits', label: 'Authored commits' }, { kind: 'coauthoredCommits', label: 'Co-authored commits' },
  { kind: 'pullRequests', label: 'Pull requests' }, { kind: 'reviews', label: 'Reviews' },
  { kind: 'issues', label: 'Issues' }, { kind: 'releases', label: 'Releases' }
];

/** One row per year: contributed commits, then each kind as a figure. Words come from recordFigure. */
function WorkByYear({ years, periods, commits }: { years: number[]; periods: PeriodAnalytics[]; commits: Map<number, number> }) {
  const cell = (p: PeriodAnalytics, kind: ActivityKind) => recordFigure(p.activity[kind], p.coverage.activity[kind].status);
  return (
    <>
      <ol className="story-years">
        {years.map((year, i) => (
          <li key={year}>
            <Link className="num" href={`/story/${year}`}>{year}</Link>
            <p className="num story-years-total">{n(commits.get(year) ?? periods[i].activity.contributedCommits)} <span className="note">commits</span></p>
            <dl>{KINDS.map(k => <div key={k.kind}><dt>{k.label}</dt><dd className="num">{cell(periods[i], k.kind)}</dd></div>)}</dl>
          </li>
        ))}
      </ol>
      <details className="as-table">
        <summary>Show as table</summary>
        <div className="table-scroll">
          <table>
            <caption className="sr">Records per year, {zoneName()} time</caption>
            <thead><tr><th scope="col">Year</th><th scope="col" className="num">Commits</th>{KINDS.map(k => <th key={k.kind} scope="col" className="num">{k.label}</th>)}</tr></thead>
            <tbody>{years.map((year, i) => (
              <tr key={year}><th scope="row" className="num">{year}</th><td className="num">{n(commits.get(year) ?? periods[i].activity.contributedCommits)}</td>
                {KINDS.map(k => <td key={k.kind} className="num">{cell(periods[i], k.kind)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}

const range = (repo: RepositoryAnalytics) => repo.activityRange
  ? `${shortDate(lagosDate(repo.activityRange.firstUtc))} to ${shortDate(lagosDate(repo.activityRange.latestUtc))}` : 'No dated activity';

function AllTimeSave({ calendars, years, ids }: { calendars: CalendarCell[][]; years: number[]; ids: number[] }) {
  const snapshot = use(api.snapshot());
  const all = use(api.allTime());
  const repositories = useCardRepositories(ids);
  const { calendar, activity } = all;
  const figures = [
    { value: calendar.contributions, label: 'GitHub contributions' },
    { value: calendar.activeDays, label: 'Active days' },
    { value: activity.totalRecords, label: `Records on ${zoneName()} time` }
  ].flatMap(f => f.value === null ? [] : [{ value: n(f.value), label: f.label }]);
  const card: ShareCard = { numeral: `${years[0]}–${years.at(-1)}`, figures, calendars: years.map((year, i) => ({ year, cells: calendars[i] })),
    repositories, sealed: `Sealed ${sealed(snapshot.cutoffUtc)}`, fileName: 'wrapped-all-time' };
  return <SaveImage card={card} />;
}

export default function StoryAllTime() {
  const [years, all, snapshot, calendars, periods, compositions, total, repos] = [use(api.years()), use(api.allTime()), use(api.snapshot()),
    use(api.calendars()), use(api.periods()), use(api.compositions()), use(api.compositionAllTime()), use(api.repositories())];
  const stack = total.status !== 'unavailable' && programmingTotal(total) > 0;
  const desktop = useMedia('(min-width: 1024px)');
  const phone = useMedia('(max-width: 767px)');
  const { calendar } = all;
  const streak = calendar.longestStreak && calendar.longestStreak.days >= 2 ? calendar.longestStreak : null;
  const best = calendar.mostActiveDay;
  const defining = repos.mostActive.slice(0, 5);
  const longest = repos.longestHistory[0]?.observedSpanDays ? repos.longestHistory[0] : null;
  const firstUtc = all.activityRange?.firstUtc ?? null;
  const commits = new Map(all.commitsByYear.map(r => [r.year, r.contributedCommits]));
  const ids = ['opening', 'growth', 'work', ...(streak ? ['streak'] : []), ...(best ? ['day'] : []), ...(defining.length ? ['projects'] : []),
    ...(longest ? ['longest'] : []), ...(firstUtc ? ['first'] : []), ...(stack ? ['stack'] : []), 'years', 'finale'];
  const { active, index: at, total: count } = useChapters(ids);
  const first = years[0];
  const last = years[years.length - 1];

  const highlight = useMemo(() => {
    if (active === 'streak' && streak) return new Set(daysBetween(streak.start, streak.end));
    if (active === 'day' && best) return new Set([best.date]);
    return null;
  }, [active, streak, best]);

  return (
    <div className="story story--all">
      {desktop && (
        <aside className="spine spine--all" aria-label="Every year's calendar">
          <div className="spine-panel"><ArchiveWall years={years} calendars={calendars} orientation="upright" highlight={highlight} /></div>
        </aside>
      )}
      <div className="chapters">
        <div className="story-count"><p className="num">{at + 1} of {count}</p></div>
        <section id="opening" className="ch ch-opening-all" aria-labelledby="all-title">
          <Monument as="h1" lines={phone ? [`${first}–`, `${last}`] : [`${first}–${last}`]} label={`All time, ${first} to ${last}`}
            className="leaves" />
          <div className="opening-text">
            <p className="lead">
              {calendar.contributions === null ? "GitHub's calendar is not verified for this archive."
                : `${plural(calendar.contributions, 'GitHub contribution')} across ${plural(years.length, 'year')}, on ${plural(calendar.activeDays ?? 0, 'day')}.`}
            </p>
            <p className="note">So far, through {shortDate(calendar.observedThroughDate ?? snapshot.cutoffUtc.slice(0, 10))}. Sealed {sealed(snapshot.cutoffUtc)}.</p>
            <a className="button" href="#growth">Begin<Arrow /></a>
          </div>
          {!desktop && <ArchiveWall years={years} calendars={calendars} orientation="upright" className="wall--fragment" />}
        </section>

        <section id="growth" className="ch rise" aria-labelledby="growth-title">
          <h2 id="growth-title">The work grew year by year</h2>
          <p className="lead">GitHub contributions per year. {last} is counted through {shortDate(calendar.observedThroughDate ?? '')}.</p>
          <GrowthBars years={years} periods={periods} />
        </section>

        <section id="work" className="ch rise" aria-labelledby="work-title">
          <h2 id="work-title">The work, year by year</h2>
          <WorkByYear years={years} periods={periods} commits={commits} />
          <p className="note">{recordsNote()}</p>
        </section>

        {streak && <StreakChapter streak={streak} title="Your longest run" />}
        {best && <DayChapter day={best} />}

        {defining.length > 0 && (
          <section id="projects" className="ch rise" aria-labelledby="projects-title">
            <h2 id="projects-title">The projects that defined the work</h2>
            <p className="lead">The five repositories with the most records.</p>
            <ul className="story-rows story-rows--repos">
              {defining.map(r => (
                <li key={r.id}>
                  <Link href={`/explore/repositories/${r.id}`}><span><RepoName name={r} /></span><span className="num">{range(r)}</span></Link>
                </li>
              ))}
            </ul>
            <p className="note">First and latest activity, on {zoneName()} dates.</p>
          </section>
        )}

        {longest && (
          <section id="longest" className="ch rise" aria-labelledby="longest-title">
            <h2 id="longest-title">Your longest-running project</h2>
            <p className="figure-big"><CountUp value={longest.observedSpanDays!} /></p>
            <p className="lead">days between its first and latest activity.</p>
            <p className="quiet"><Link href={`/explore/repositories/${longest.id}`}><RepoName name={longest} /></Link>, {range(longest)}.</p>
          </section>
        )}

        {firstUtc && (
          <section id="first" className="ch rise" aria-labelledby="first-title">
            <h2 id="first-title">Your first record</h2>
            <p className="day-date">{shortDate(lagosDate(firstUtc))}</p>
            <p className="lead">{lagosTime(firstUtc)} {zoneName()} time. Your first recorded activity in this archive.</p>
          </section>
        )}

        {stack && (
          <section id="stack" className="ch rise" aria-labelledby="stack-title">
            <h2 id="stack-title">Your stack over time</h2>
            <p className="lead">Lines changed in your commits, and the frameworks in the repositories you worked in.</p>
            <StackOverTime years={years} compositions={compositions} total={total} />
          </section>
        )}

        <section id="years" className="ch" aria-labelledby="years-title">
          <h2 id="years-title">Read one year</h2>
          <YearIndex years={years} periods={periods} />
        </section>
        <section id="finale" aria-label="All-time finale">
          <ClosingFooter text={`${first}–${last}`} invitation="Open any day in the archive." action="Explore the archive" href="/explore">
            <Finale title="Explore the archive" />
            <Suspense fallback={null}><AllTimeSave calendars={calendars} years={years} ids={all.repositories.map(r => r.repositoryId).slice(0, 8)} /></Suspense>
          </ClosingFooter>
        </section>
      </div>
    </div>
  );
}
