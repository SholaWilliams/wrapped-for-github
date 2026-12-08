import { use } from 'react';
import { ArchiveWall, Arrow, ClosingFooter } from '../components/Story.tsx';
import { Monument } from '../components/Monument.tsx';
import { api } from '../lib/api.ts';
import type { PeriodAnalytics } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { n, plural, sealed, shortDate } from '../lib/format.ts';
import { useMedia } from '../lib/motion.ts';
import { Link } from '../lib/router.tsx';

const NBSP = String.fromCharCode(0xa0);

/** Year index line: native calendar figures only, with the coverage words for partial and unverified years. */
function yearLine(period: PeriodAnalytics) {
  const { calendar } = period;
  if (calendar.contributions === null) return { figure: 'Not verified', days: "GitHub's calendar is not verified" };
  const soFar = calendar.status === 'partial' && calendar.observedThroughDate ? `So far, through ${shortDate(calendar.observedThroughDate)}` : '';
  return { figure: n(calendar.contributions), days: `${plural(calendar.activeDays ?? 0, 'active day')}${soFar ? ` · ${soFar}` : ''}` };
}

export function YearIndex({ years, periods }: { years: number[]; periods: PeriodAnalytics[] }) {
  return (
    <ol className="year-index rise">
      {years.map((year, i) => {
        const line = yearLine(periods[i]);
        return (
          <li key={year}>
            <Link href={`/story/${year}`} className="year-row">
              <span className="year-block num" style={yearStyle(year)}>{year}</span>
              <span className="year-figure num">{line.figure}<span className="unit"> contributions</span></span>
              <span className="year-days">{line.days}</span>
              <Arrow />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export default function Landing() {
  const [years, all, snapshot, calendars, periods] = [use(api.years()), use(api.allTime()), use(api.snapshot()),
    use(api.calendars()), use(api.periods())];
  const phone = useMedia('(max-width: 767px)');
  const first = years[0];
  const last = years[years.length - 1];
  const contributions = all.calendar.contributions;
  return (
    <>
      <section className="cover">
        <p className="cover-line">
          {contributions === null ? "GitHub's calendar is not verified for this archive" : `${n(contributions)} GitHub contributions`},
          sealed {sealed(snapshot.cutoffUtc).replaceAll(' ', NBSP)}.
        </p>
        <Link className="button cover-action" href="/story/all-time">Start the story<Arrow /></Link>
        <Monument as="h1" lines={phone ? [`${first}–`, `${last}`] : [`${first}–${last}`]}
          label={`Your engineering archive, ${first} to ${last}`} className="cover-span leaves" />
      </section>

      <section className="wall-section" aria-labelledby="wall-title">
        <div className="section-head rise">
          <h2 id="wall-title">{plural(years.length, 'year')}, one square per day</h2>
          <p>Each strip is one year of GitHub's own calendar. Pick a square to open that day.</p>
        </div>
        <ArchiveWall years={years} calendars={calendars} className="rise" />
      </section>

      <section className="index-section" aria-labelledby="index-title">
        <h2 id="index-title" className="section-head">Read one year</h2>
        <YearIndex years={years} periods={periods} />
      </section>

      <ClosingFooter text={`${first}–${last}`} invitation="Open any day in the archive." action="Explore the archive" href="/explore" />
    </>
  );
}
