import { use, useEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { CalendarGrid, CalendarLegend } from '../components/CalendarGrid.tsx';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { DayDetail } from '../components/DayDetail.tsx';
import { api } from '../lib/api.ts';
import type { CalendarCell } from '../lib/api.ts';
import { cellThresholds, yearStyle } from '../lib/calendar.ts';
import { cellState, cellValue, clockName, n, plural, shiftDay, zoneName } from '../lib/format.ts';
import type { Clock } from '../lib/format.ts';
import { useMedia } from '../lib/motion.ts';
import { Link, navigate, setSearch, useSearch } from '../lib/router.tsx';
import NotFound from './NotFound.tsx';
import '../styles/explore-a.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Twelve month blocks from the cells only (component map §4.7). */
function MonthSummaryRow({ year, cells, clock }: { year: number; cells: CalendarCell[]; clock: Clock }) {
  const months = MONTHS.map((name, m) => {
    const inMonth = cells.filter(c => Number(c.period.start.slice(5, 7)) === m + 1);
    const states = inMonth.map(c => cellState(c, clock));
    const counted = inMonth.filter((_, i) => states[i] === 'count' || states[i] === 'partial');
    return {
      name, index: m, sum: counted.reduce((s, c) => s + (cellValue(c, clock) ?? 0), 0),
      active: counted.filter(c => (cellValue(c, clock) ?? 0) > 0).length,
      unobserved: states.every(s => s === 'unobserved'),
      incomplete: states.includes('unavailable'),
      soFar: states.includes('partial') || (states.includes('unobserved') && !states.every(s => s === 'unobserved'))
    };
  });
  const max = Math.max(1, ...months.map(m => m.sum));
  return (
    <ol className="months" style={yearStyle(year)} aria-label={`${clockName(clock)} by month, ${year}`}>
      {months.map(m => (
        <li key={m.name} className={m.unobserved ? 'unobserved' : ''}>
          {m.unobserved ? <>
            <span className="month-name">{m.name}</span>
            <span className="note">Not yet observed</span>
          </> : (
            <Link href={`/explore/analytics?period=${year}-${String(m.index + 1).padStart(2, '0')}`} className="xp-month">
              <span className="month-name">{m.name}</span>
              <span className="month-sum num">{n(m.sum)}{m.incomplete && <span className="note"> Incomplete</span>}{!m.incomplete && m.soFar && <span className="note"> So far</span>}</span>
              <span className="note">{plural(m.active, 'active day')}</span>
              <span className="month-bar" style={{ '--v': m.sum / max } as CSSProperties} aria-hidden="true" />
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}

export function Segmented<T extends string>({ legend, name, value, options, onChange }: {
  legend: string; name: string; value: T; options: [T, string][]; onChange: (value: T) => void;
}) {
  return (
    <fieldset className="segmented">
      <legend>{legend}</legend>
      {options.map(([key, label]) => (
        <label key={key}><input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} /><span>{label}</span></label>
      ))}
    </fieldset>
  );
}

function Drawer({ year, date, cell, onStep, onClose }: {
  year: number; date: string | null; cell: CalendarCell | undefined; onStep: (s: -1 | 1) => void; onClose: () => void;
}) {
  const wide = useMedia('(min-width: 1280px)');
  const phone = useMedia('(max-width: 767px)');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (date && !d.open) { if (phone) d.showModal(); else d.show(); }
    if (!date && d.open) d.close();
  }, [date, phone, wide]);

  const body = date && cell ? <DayDetail key={date} date={date} cell={cell} onStep={onStep} onClose={wide ? undefined : onClose} /> : null;
  // ≥ 1280: a panel beside the calendar, so the calendar never moves. Below: a dialog (modal on phones).
  if (wide) return (
    <aside className="drawer drawer--panel" aria-labelledby={body ? 'day-title' : undefined} aria-label={body ? undefined : 'Day details'}>
      {body ?? <p className="drawer-empty">Pick a day to see its records: commits, pull requests, reviews, issues and releases, on {zoneName()} time.</p>}
    </aside>
  );
  return (
    <dialog ref={dialog} className="drawer drawer--dialog" aria-labelledby="day-title" style={yearStyle(year)}
      onClose={() => date && onClose()} onKeyDown={event => { if (event.key === 'Escape' && !phone) { event.preventDefault(); onClose(); } }}>
      {body}
    </dialog>
  );
}

export default function ExploreCalendar({ year }: { year: number }) {
  const years = use(api.years());
  if (!years.includes(year)) return <NotFound />;
  return <Explorer year={year} years={years} />;
}

function Explorer({ year, years }: { year: number; years: number[] }) {
  const calendars = use(api.calendars());
  const cells = calendars[years.indexOf(year)];
  const clock: Clock = useSearch('clock') === 'lagos' ? 'lagos' : 'github';
  const scale = useSearch('scale') === 'year' ? 'year' : 'all';
  const param = useSearch('d');
  const date = param && param.startsWith(`${year}-`) && cells.some(c => c.period.start === param) ? param : null;
  const cell = cells.find(c => c.period.start === date);
  const uppers = useMemo(() => cellThresholds(scale === 'all' ? calendars.flat() : cells, clock), [scale, calendars, cells, clock]);
  // Phones scroll the year rail sideways: keep the current year in view.
  useEffect(() => {
    const rail = document.querySelector<HTMLElement>('.year-rail');
    const current = rail?.querySelector<HTMLElement>('[aria-current]');
    if (rail && current) rail.scrollLeft = current.offsetLeft - rail.offsetLeft - 16;
  }, [year]);

  const query = (next: Record<string, string | null>) => {
    const url = new URL(location.href);
    for (const [k, v] of Object.entries(next)) { if (v === null) url.searchParams.delete(k); else url.searchParams.set(k, v); }
    return url.search;
  };
  const goYear = (target: number, d: string | null = null) => {
    if (years.includes(target)) navigate(`/explore/calendar/${target}${query({ d })}`);
  };
  const open = (d: string) => setSearch('d', d);
  const close = () => {
    const previous = date;
    setSearch('d', null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.cal-grid [data-date="${previous}"]`)?.focus());
  };
  const step = (s: -1 | 1) => {
    if (!date) return;
    const next = shiftDay(date, s);
    if (next.startsWith(`${year}-`)) open(next); else goYear(year + s, next);
  };

  return (
    <div className="explore" style={yearStyle(year)}>
      <div className="explore-bar">
        <p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Calendar</p>
        <Link href={`/story/${year}`} className="story-link">Read the {year} story</Link>
      </div>
      <ExploreNav active="calendar" calendarHref={`/explore/calendar/${year}`} />
      <h1 className="sr">Contribution calendar, {year}</h1>
      <nav className="year-rail" aria-label="Year">
        {years.map(y => (
          <Link key={y} href={`/explore/calendar/${y}${query({ d: null })}`} className="num" style={yearStyle(y)}
            aria-current={y === year ? 'page' : undefined}>{y}</Link>
        ))}
        <Link href="/explore/calendar/all" className="all">All years</Link>
      </nav>
      <div className={`explore-body${date ? ' has-day' : ''}`}>
        <div className="explore-main">
          <div className="controls">
            <Segmented legend="Clock" name="clock" value={clock} onChange={v => setSearch('clock', v === 'github' ? null : v)}
              options={[['github', 'GitHub contributions'], ['lagos', `Records on ${zoneName()} time`]]} />
            <Segmented legend="Scale" name="scale" value={scale} onChange={v => setSearch('scale', v === 'all' ? null : v)}
              options={[['all', 'All years'], ['year', 'This year']]} />
          </div>
          <CalendarGrid year={year} cells={cells} clock={clock} uppers={uppers} selected={date} live onOpen={open}
            onYearStep={s => goYear(year + s)} className="explore-cal" />
          <CalendarLegend year={year} clock={clock} uppers={uppers} />
          {clock === 'lagos' && <p className="note">Stored records counted by their {zoneName()} date. They are not added to GitHub's own calendar counts.</p>}
          <h2 className="months-title">{year} by month</h2>
          <MonthSummaryRow year={year} cells={cells} clock={clock} />
        </div>
        <Drawer year={year} date={date} cell={cell} onStep={step} onClose={close} />
      </div>
    </div>
  );
}
