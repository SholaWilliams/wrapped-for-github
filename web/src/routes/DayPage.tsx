import { Suspense, use, useEffect } from 'react';
import { HourStrip, RecordTable, dayMarks } from '../components/DayDetail.tsx';
import { SaveImage } from '../components/SaveImage.tsx';
import { RepoName } from '../components/Stack.tsx';
import { api, repositoryNames } from '../lib/api.ts';
import type { CalendarCell } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { cellState, cellWords, fullDate, n, plural, sealed, shiftDay, shortDate, zoneName } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import NotFound from './NotFound.tsx';
import '../styles/day.css';

const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && shiftDay(date, 0) === date;

export default function DayPage({ date }: { date: string }) {
  const years = use(api.years());
  if (!validDate(date) || !years.includes(Number(date.slice(0, 4)))) return <NotFound />;
  return <Day date={date} years={years} />;
}

function Day({ date, years }: { date: string; years: number[] }) {
  const year = Number(date.slice(0, 4));
  const cells = use(api.calendar(year));
  const cell = cells.find(c => c.period.start === date);
  const prev = shiftDay(date, -1);
  const next = shiftDay(date, 1);
  const hasPrev = years.includes(Number(prev.slice(0, 4)));
  const hasNext = years.includes(Number(next.slice(0, 4)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'ArrowLeft' && hasPrev) navigate(`/day/${prev}`);
      if (e.key === 'ArrowRight' && hasNext) navigate(`/day/${next}`);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [prev, next, hasPrev, hasNext]);

  if (!cell) return <NotFound />;
  const github = cellState(cell, 'github');
  return (
    <article className="day-page">
      <section className="ch on-field day-poster" style={yearStyle(year)} aria-labelledby="day-h1">
        <h1 id="day-h1" tabIndex={-1} className="day-date">{fullDate(date)}</h1>
        <GithubFigure cell={cell} />
        {github !== 'unobserved' && (
          <Suspense fallback={<p className="note" aria-busy="true">Loading records.</p>}>
            <Poster date={date} year={year} cell={cell} />
          </Suspense>
        )}
        <nav className="day-nav" aria-label="Days">
          {hasPrev ? <Link className="button" href={`/day/${prev}`} rel="prev">← {shortDate(prev)}</Link> : <span className="day-nav-end">Start of the archive</span>}
          {hasNext ? <Link className="button" href={`/day/${next}`} rel="next">{shortDate(next)} →</Link> : <span className="day-nav-end">End of the archive</span>}
          <Link className="day-year" href={`/explore/calendar/${year}?d=${date}`}>See {year}</Link>
        </nav>
      </section>
    </article>
  );
}

function GithubFigure({ cell }: { cell: CalendarCell }) {
  const state = cellState(cell, 'github');
  const count = cell.contributionCalendarCount ?? 0;
  if (state === 'unobserved') return <p className="day-words">This date is after the archive was sealed.</p>;
  if (state === 'unavailable') return <p className="day-words">GitHub's calendar is not verified for this date.</p>;
  return (
    <div className="day-figure-block">
      <p className="figure-big num">{n(count)}</p>
      <p className="lead">GitHub contributions{state === 'partial' && ' so far. Observed until the archive was sealed.'}</p>
    </div>
  );
}

function Poster({ date, year, cell }: { date: string; year: number; cell: CalendarCell }) {
  const day = use(api.day(date));
  const names = use(repositoryNames(day.involvedRepositoryIds));
  const snapshot = use(api.snapshot());
  const cells = use(api.calendar(year));
  const records = day.activity.totalRecords;
  const github = day.contributionCalendarCount;
  const state = cellState(cell, 'github');
  const repos = day.involvedRepositoryIds.map(id => names.get(id));
  const card = {
    year,
    numeral: shortDate(date),
    figures: [
      { value: state === 'count' || state === 'partial' || state === 'zero' ? n(github ?? 0) : cellWords(cell, 'github'), label: state === 'partial' ? 'GitHub contributions so far' : 'GitHub contributions' },
      { value: n(records), label: `Records on ${zoneName()} time` },
      { value: n(repos.length), label: repos.length === 1 ? 'Repository' : 'Repositories' }
    ],
    calendars: [{ year, cells }],
    date,
    repositories: repos.flatMap(r => r ? [{ name: r.fullName, private: r.visibility.toLowerCase() === 'private' }] : []),
    sealed: `Sealed ${sealed(snapshot.cutoffUtc)}`,
    fileName: `wrapped-${date}`
  };
  return (
    <>
      <div className="day-figure-block">
        <p className="day-second num">{plural(records, 'record')} <span>on {zoneName()} time</span></p>
      </div>
      {github !== null && github !== records && (
        <p className="note">GitHub counts its own calendar date. Records use {zoneName()} time, so a record near midnight can fall on another date.</p>
      )}
      {state === 'zero' && records === 0 && <p className="lead">No contributions and no records on this day.</p>}
      {records > 0 && <HourStrip marks={dayMarks(day)} />}
      {repos.length > 0 && (
        <section aria-label="Repositories">
          <h2 className="day-h2">{plural(repos.length, 'repository', 'repositories')}</h2>
          <ul className="day-repos">{repos.map((r, i) => <li key={i}><RepoName name={r} /></li>)}</ul>
        </section>
      )}
      {records > 0 && (
        <section aria-label="Records" className="day-records">
          <h2 className="day-h2">Records</h2>
          <div className="table-scroll"><RecordTable day={day} names={names} /></div>
          <p className="note">Lines leave out bulk imports and excluded files.</p>
        </section>
      )}
      <SaveImage card={card} />
    </>
  );
}
