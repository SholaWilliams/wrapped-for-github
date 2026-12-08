import { use } from 'react';
import { CalendarLegend } from '../components/CalendarGrid.tsx';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { ArchiveWall } from '../components/Story.tsx';
import { api } from '../lib/api.ts';
import { cellThresholds, yearStyle } from '../lib/calendar.ts';
import { Link } from '../lib/router.tsx';
import '../styles/explore-a.css';

export default function ExploreCalendarAll() {
  const years = use(api.years());
  const calendars = use(api.calendars());
  const latest = years[years.length - 1];
  const uppers = cellThresholds(calendars.flat(), 'github');
  return (
    <div className="explore" style={yearStyle(latest)}>
      <div className="explore-bar"><p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Calendar</p></div>
      <ExploreNav active="calendar" calendarHref={`/explore/calendar/${latest}`} />
      <h1 className="sr">Contribution calendar, all years</h1>
      <nav className="year-rail" aria-label="Year">
        {years.map(y => <Link key={y} href={`/explore/calendar/${y}`} className="num" style={yearStyle(y)}>{y}</Link>)}
        <Link href="/explore/calendar/all" className="all" aria-current="page">All years</Link>
      </nav>
      <div className="explore-body xp-body">
        <div className="explore-main xp-main">
          <p className="lead">Every year in one view. Squares use one scale across all years.</p>
          <div className="xp-wall-wrap"><ArchiveWall years={years} calendars={calendars} yearHref={y => `/explore/calendar/${y}`} /></div>
          <CalendarLegend year={latest} clock="github" uppers={uppers} />
          <p className="note">GitHub contributions. A square opens that day. A year number opens that year's calendar.</p>
        </div>
      </div>
    </div>
  );
}
