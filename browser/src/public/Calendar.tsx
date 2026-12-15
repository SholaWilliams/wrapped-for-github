// Loopfolio B02: the real 2025 sample month from the fictional year. Used by the home calendar dialog and the sample page.
import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { days, months, formatDate, level, stats } from './year.ts';

export function recordsText(records: number[]) {
  return records
    .map((value, i) => value + ' ' + (value === 1 ? stats[i].kind.slice(0, -1) : stats[i].kind))
    .join(' · ');
}

export function Month({ index, onChoose }: { index: number; onChoose: (n: number) => void }) {
  const d = days[index];
  const m = d.date.getUTCMonth();
  const first = days.indexOf(months[m][0]);
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const stepped = useRef<'prev' | 'next' | null>(null);
  // When a month step disables the arrow that was activated, move focus to the other arrow instead of losing it.
  useLayoutEffect(() => {
    const direction = stepped.current;
    stepped.current = null;
    if (direction === 'next' && next.current?.disabled) prev.current?.focus();
    else if (direction === 'prev' && prev.current?.disabled) next.current?.focus();
  }, [m]);
  const step = (direction: 'prev' | 'next', target: number) => { stepped.current = direction; onChoose(target); };
  return (
    <div className="month">
      <div className="month-head">
        <button ref={prev} type="button" className="icon-button" aria-label="Previous month" disabled={!m} onClick={() => step('prev', first - 1)}>
          <Icon name="back" />
        </button>
        <span className="mono">{d.date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} / 2025</span>
        <button ref={next} type="button" className="icon-button" aria-label="Next month" disabled={m === 11} onClick={() => step('next', first + months[m].length)}>
          <Icon name="next" />
        </button>
      </div>
      <h3>{d.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })}</h3>
      <div className="month-scroll">
        <div className="month-grid" role="group" aria-label={d.date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}>
          {'SMTWTFS'.split('').map((w, i) => <small key={i} aria-hidden="true">{w}</small>)}
          {months[m].map((day, i) => (
            <button
              type="button"
              key={i}
              style={i === 0 ? { gridColumnStart: day.date.getUTCDay() + 1 } : undefined}
              aria-label={formatDate(day.date) + ', ' + day.contributions + ' contributions'}
              aria-pressed={day === d}
              className={'l' + level(day.contributions)}
              onClick={() => onChoose(first + i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CalendarBody({ index, onChoose, onClose }: { index: number; onChoose: (n: number) => void; onClose: () => void }) {
  const d = days[index];
  const total = d.records.reduce((a, b) => a + b, 0);
  return (
    <>
      <h2 id="calendar-title" className="sr-only">Sample 2025 calendar</h2>
      <div className="cal-top">
        <span className="mono">Sample / 2025</span>
        <button type="button" className="icon-button" aria-label="Close calendar" onClick={onClose}><Icon name="close" /></button>
      </div>
      <Month index={index} onChoose={onChoose} />
      <div aria-live="polite" aria-atomic="true">
        <p className="cal-count"><b>{d.contributions} GitHub {d.contributions === 1 ? 'contribution' : 'contributions'}</b> · {formatDate(d.date)}</p>
        <p className="cal-records"><b>{total} local records</b> · {recordsText(d.records)}</p>
      </div>
      <p className="cal-note">GitHub counts contributions on its calendar. The project list uses Lagos time. The dates and counting rules differ.</p>
    </>
  );
}
