import { Suspense, use, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { CalendarGrid } from '../components/CalendarGrid.tsx';
import { DayChapter, Finale, MonthChapter, NewChapter, ProjectsChapter, StreakChapter, ThenNow, WorkChapter, daysBetween, lagosDate,
  useCardRepositories } from '../components/Chapters.tsx';
import { SaveImage } from '../components/SaveImage.tsx';
import { Monument } from '../components/Monument.tsx';
import { FrameworkLineUp, LanguageBar, UpgradeList } from '../components/Stack.tsx';
import { Arrow, ClosingFooter, CountUp } from '../components/Story.tsx';
import { api } from '../lib/api.ts';
import type { CalendarCell, PeriodAnalytics } from '../lib/api.ts';
import { cellThresholds, weekOf, weekday, yearStyle } from '../lib/calendar.ts';
import { cellState, n, plural, sealed, shortDate, weekdays, zoneName } from '../lib/format.ts';
import { useMedia } from '../lib/motion.ts';
import { useChapters } from '../lib/paging.ts';
import type { ShareCard } from '../lib/share-image.ts';
import { mainFrameworks, programmingLines, programmingShares, programmingTotal, supportingFrameworks } from '../lib/stack.ts';
import { Link, navigate } from '../lib/router.tsx';
import NotFound from './NotFound.tsx';
import '../styles/story.css';

function openingSentence(period: PeriodAnalytics, year: number) {
  const { calendar } = period;
  if (calendar.contributions === null) return [`GitHub's calendar for ${year} is not verified in this archive.`];
  const lines = [`${plural(calendar.contributions, 'GitHub contribution')} on ${plural(calendar.activeDays ?? 0, 'day')}.`];
  if (period.period.calendar.state === 'partial' && period.period.calendar.throughDate) lines.push(`So far, through ${shortDate(period.period.calendar.throughDate)}.`);
  return lines;
}

/** Weeks of the busiest month, or the last observed weeks: the phone's calendar fragment. */
function fragmentWeeks(period: PeriodAnalytics, cells: CalendarCell[], year: number): [number, number] {
  const month = period.calendar.mostActiveMonth?.month;
  if (month) {
    const last = new Date(Date.UTC(year, Number(month.slice(5)), 0)).toISOString().slice(0, 10);
    return [weekOf(`${month}-01`), weekOf(last)];
  }
  const observed = cells.filter(c => cellState(c, 'github') !== 'unobserved');
  const end = weekOf(observed.at(-1)?.period.start ?? `${year}-12-31`);
  return [Math.max(0, end - 4), end];
}

function WeekdayBars({ values, onHighlight }: { values: readonly number[]; onHighlight: (day: number | null) => void }) {
  const max = Math.max(1, ...values);
  const top = values.indexOf(Math.max(...values));
  return (
    <figure className="weekday-figure">
      <div className="weekday-bars" onPointerLeave={() => onHighlight(null)}>
        {values.map((value, day) => (
          <button type="button" key={day} className={`wbar${day === top ? ' top' : ''}`} style={{ '--v': value / max } as CSSProperties}
            onPointerEnter={() => onHighlight(day)} onFocus={() => onHighlight(day)} onBlur={() => onHighlight(null)}
            aria-label={`${weekdays[day]}: ${plural(value, 'contribution')}. Lights ${weekdays[day]}s on the calendar.`}>
            <span className="wbar-value num" aria-hidden="true">{n(value)}</span>
            <span className="wbar-fill" aria-hidden="true" />
            <span className="wbar-day" aria-hidden="true">{weekdays[day].slice(0, 3)}</span>
          </button>
        ))}
      </div>
      <details className="as-table">
        <summary>Show as table</summary>
        <table>
          <caption className="sr">GitHub contributions by weekday</caption>
          <thead><tr><th scope="col">Weekday</th><th scope="col">Contributions</th></tr></thead>
          <tbody>{values.map((v, d) => <tr key={d}><th scope="row">{weekdays[d]}</th><td className="num">{n(v)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

export default function StoryYear({ year }: { year: number }) {
  const years = use(api.years());
  if (!years.includes(year)) return <NotFound />;
  return <Story year={year} years={years} />;
}

function YearSave({ year, period, cells }: { year: number; period: PeriodAnalytics; cells: CalendarCell[] }) {
  const snapshot = use(api.snapshot());
  const repositories = useCardRepositories(period.repositories.map(r => r.repositoryId));
  const { calendar, activity } = period;
  const figures = [
    { value: calendar.contributions, label: 'GitHub contributions' },
    { value: calendar.activeDays, label: 'Active days' },
    { value: activity.totalRecords, label: `Records on ${zoneName()} time` }
  ].flatMap(f => f.value === null ? [] : [{ value: n(f.value), label: f.label }]);
  const card: ShareCard = { year, numeral: String(year), figures, calendars: [{ year, cells }], repositories,
    sealed: `Sealed ${sealed(snapshot.cutoffUtc)}`, fileName: `wrapped-${year}` };
  return <SaveImage card={card} />;
}

function Story({ year, years }: { year: number; years: number[] }) {
  const [period, cells, composition, repos] = [use(api.year(year)), use(api.calendar(year)), use(api.compositionYear(year)), use(api.repositories())];
  const previous = years.includes(year - 1);
  const cmp = previous ? use(api.compare(year - 1, year)) : null;
  const desktop = useMedia('(min-width: 1024px)');
  const uppers = useMemo(() => cellThresholds(cells, 'github'), [cells]);
  const { calendar } = period;
  const rhythm = !!calendar.activeDays && !!calendar.weekdayContributions;
  const streak = calendar.longestStreak && calendar.longestStreak.days >= 2 ? calendar.longestStreak : null;
  const best = calendar.mostActiveMonth;
  const topDay = calendar.mostActiveDay;
  const work = period.period.records.state !== 'unobserved';
  const projects = period.repositoryCount >= 1;
  const fresh = repos.mostActive.filter(r => r.activityRange && lagosDate(r.activityRange.firstUtc).startsWith(`${year}-`));
  const stack = composition.status !== 'unavailable' && programmingTotal(composition) > 0;
  const upgrades = composition.upgrades.length > 0;
  const then = !!cmp && cmp.basis !== 'unavailable' && cmp.changes !== null;
  const ids = ['opening', ...(rhythm ? ['rhythm'] : []), ...(streak ? ['streak'] : []), ...(best ? ['month'] : []), ...(topDay ? ['day'] : []),
    ...(work ? ['work'] : []), ...(projects ? ['projects'] : []), ...(fresh.length ? ['new'] : []), ...(stack ? ['stack'] : []),
    ...(upgrades ? ['upgrades'] : []), ...(then ? ['then'] : []), 'finale'];
  const { active, index: at, total } = useChapters(ids);
  const [weekdayLit, setWeekdayLit] = useState<number | null>(null);

  const highlight = useMemo(() => {
    if (active === 'streak' && streak) return new Set(daysBetween(streak.start, streak.end));
    if (active === 'month' && best) return new Set(cells.map(c => c.period.start).filter(d => d.startsWith(best.month)));
    if (active === 'day' && topDay) return new Set([topDay.date]);
    if (active !== 'rhythm') return null;
    const lit = cells.filter(c => cellState(c, 'github') === 'count' || cellState(c, 'github') === 'partial')
      .map(c => c.period.start).filter(date => weekdayLit === null || weekday(date) === weekdayLit);
    return new Set(lit);
  }, [active, cells, weekdayLit, streak, best, topDay]);

  const open = (date: string) => navigate(`/explore/calendar/${year}?d=${date}`);
  const index = years.indexOf(year);
  const digits = String(year);

  return (
    <div className="story" style={yearStyle(year)}>
      {desktop && (
        <aside className="spine on-field" aria-label={`${year} calendar`}>
          <div className="spine-panel">
            <CalendarGrid year={year} cells={cells} clock="github" uppers={uppers} orientation="upright" weekBars
              highlight={highlight} onOpen={open} className="spine-cal" />
          </div>
        </aside>
      )}
      <div className="chapters">
        <div className="story-count"><p className="num">{at + 1} of {total}</p></div>
        <section id="opening" className="ch ch-opening on-field" aria-labelledby="year-title">
          {!desktop && (
            <div className="fragment">
              <CalendarGrid year={year} cells={cells} clock="github" uppers={uppers} orientation="upright"
                weeks={fragmentWeeks(period, cells, year)} onOpen={open} />
            </div>
          )}
          <Monument as="h1" lines={desktop ? [digits] : [digits.slice(0, 2), digits.slice(2)]} label={`${year} in review`} fit={desktop}
            className="opening-numeral leaves" style={{ viewTransitionName: `year-${year}` }} />
          {desktop && <div className="opening-numeral cross" aria-hidden="true"><Monument lines={[digits]} label="" /></div>}
          <div className="opening-text">
            {openingSentence(period, year).map(line => <p key={line} className="lead">{line}</p>)}
            {ids.length > 2 && <a className="button" href={`#${ids[1]}`}>Begin<Arrow /></a>}
          </div>
        </section>

        {rhythm && (
          <section id="rhythm" className="ch rise" aria-labelledby="rhythm-title">
            <h2 id="rhythm-title">How often you showed up</h2>
            <p className="figure-big"><CountUp value={calendar.activeDays!} /></p>
            <p className="lead">active days of {plural(calendar.verifiedDays, 'verified day')}.
              {calendar.mostActiveWeekday && ` Your busiest weekday was ${weekdays[calendar.mostActiveWeekday.weekday]}.`}</p>
            <WeekdayBars values={calendar.weekdayContributions!} onHighlight={setWeekdayLit} />
            <p className="note">GitHub's calendar dates, as GitHub reports them.</p>
          </section>
        )}

        {streak && <StreakChapter streak={streak} />}
        {best && <MonthChapter year={year} best={best} cells={cells} />}
        {topDay && <DayChapter day={topDay} />}
        {work && <WorkChapter period={period} year={year} />}
        {projects && <ProjectsChapter period={period} />}
        {fresh.length > 0 && <NewChapter year={year} repos={fresh} />}

        {stack && (
          <section id="stack" className="ch rise" aria-labelledby="stack-title">
            <h2 id="stack-title">What you wrote in {year}</h2>
            <p className="figure-big figure-long"><CountUp value={composition.lines.changed} /></p>
            <p className="lead">lines changed in your commits. Mostly {programmingLines(composition)[0].language}.</p>
            <LanguageBar shares={programmingShares(composition)} />
            <FrameworkLineUp frameworks={mainFrameworks(composition).slice(0, 6)} showYears={false} />
            {supportingFrameworks(composition).length > 0 && (
              <p className="quiet">Also in these repositories: {supportingFrameworks(composition).slice(0, 6).map(f => f.name).join(', ')}.</p>
            )}
            <p className="note">From your own commits. Bulk imports ({n(composition.commits.bulkImports)} commits), generated files and vendored libraries are left out.
              {composition.status === 'partial' && ` ${n(composition.commits.measured + composition.commits.partial)} of ${n(composition.commits.inScope)} commits measured.`}</p>
          </section>
        )}

        {upgrades && (
          <section id="upgrades" className="ch rise" aria-labelledby="upgrades-title">
            <h2 id="upgrades-title">What you upgraded</h2>
            <UpgradeList upgrades={composition.upgrades} />
          </section>
        )}

        {then && <ThenNow year={year} cmp={cmp!} />}

        <section id="finale" aria-label={`${year} finale`}>
          <ClosingFooter year={year} text={digits} invitation={`Explore ${year} day by day.`} action={`Open the ${year} calendar`}
            href={`/explore/calendar/${year}`}>
            <Finale title={`Explore ${year}`} />
            <Suspense fallback={null}><YearSave year={year} period={period} cells={cells} /></Suspense>
            <p className="closing-links">
              {index > 0 && <Link href={`/story/${years[index - 1]}`}>Read {years[index - 1]}</Link>}
              {index < years.length - 1 && <Link href={`/story/${years[index + 1]}`}>Read {years[index + 1]}</Link>}
            </p>
          </ClosingFooter>
        </section>
      </div>
    </div>
  );
}
