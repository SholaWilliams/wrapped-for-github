import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { CalendarCell } from '../lib/api.ts';
import { leadingBlanks, level, levelRanges, monthStarts, weekCount, weekOf, weekday, yearStyle } from '../lib/calendar.ts';
import { cellState, cellValue, cellWords, clockName, fullDate, shiftDay } from '../lib/format.ts';
import type { Clock } from '../lib/format.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LABEL_PX = 36;

export type CalendarProps = {
  year: number;
  cells: CalendarCell[];
  clock: Clock;
  uppers: number[];
  /** auto: horizontal when cells stay ≥ 11px and the pointer is fine, otherwise upright. */
  orientation?: 'auto' | 'upright' | 'horizontal';
  selected?: string | null;
  highlight?: ReadonlySet<string> | null;
  /** Inclusive week range to draw (a calendar fragment). */
  weeks?: readonly [number, number];
  weekBars?: boolean;
  labels?: boolean;
  /** Visible summary line under the grid for touch and keyboard users. */
  live?: boolean;
  className?: string;
  onOpen?: (date: string) => void;
  onYearStep?: (step: -1 | 1) => void;
};

type Tip = { date: string; x: number; y: number; below: boolean; edge: '' | ' left' | ' right' };

export const CalendarGrid = memo(function CalendarGrid({
  year, cells, clock, uppers, orientation = 'auto', selected = null, highlight = null, weeks, weekBars = false,
  labels = true, live = false, className = '', onOpen, onYearStep
}: CalendarProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const byDate = useMemo(() => new Map(cells.map(cell => [cell.period.start, cell])), [cells]);
  const [first, last] = weeks ?? [0, weekCount(year) - 1];
  const observed = (date: string) => { const c = byDate.get(date); return !!c && cellState(c, clock) !== 'unobserved'; };
  const defaultFocus = selected && observed(selected) ? selected
    : [...byDate.keys()].reverse().find(date => observed(date) && weekOf(date) >= first && weekOf(date) <= last) ?? null;
  const [focus, setFocus] = useState<string | null>(null);
  const active = focus && byDate.has(focus) ? focus : defaultFocus;
  const moved = useRef(false);
  const [upright, setUpright] = useState(orientation === 'upright');

  // Switch rule (component map §4.1): horizontal when cells stay ≥ 11px and the pointer is fine.
  useEffect(() => {
    if (orientation !== 'auto') { setUpright(orientation === 'upright'); return; }
    const coarse = matchMedia('(pointer: coarse)');
    const decide = () => {
      const width = wrap.current?.parentElement?.clientWidth ?? 0;
      setUpright(coarse.matches || (width - LABEL_PX) / (last - first + 1) - 3 < 11);
    };
    decide();
    const observer = new ResizeObserver(decide);
    observer.observe(wrap.current!.parentElement!);
    coarse.addEventListener('change', decide);
    return () => { observer.disconnect(); coarse.removeEventListener('change', decide); };
  }, [orientation, first, last]);

  useEffect(() => {
    if (moved.current && active) grid.current?.querySelector<HTMLElement>(`[data-date="${active}"]`)?.focus();
    moved.current = false;
  }, [active]);

  // Week rows of seven slots; blanks before 1 January and after 31 December keep the grid square.
  const rows = useMemo(() => {
    const slots: (string | null)[] = [...Array(leadingBlanks(year)).fill(null), ...cells.map(c => c.period.start)];
    while (slots.length % 7) slots.push(null);
    const out: (string | null)[][] = [];
    for (let i = 0; i < slots.length; i += 7) out.push(slots.slice(i, i + 7));
    return out.slice(first, last + 1);
  }, [cells, year, first, last]);

  const totals = useMemo(() => rows.map(row => row.reduce((sum, date) => {
    const cell = date ? byDate.get(date) : undefined;
    return sum + (cell && ['count', 'partial'].includes(cellState(cell, clock)) ? cellValue(cell, clock) ?? 0 : 0);
  }, 0)), [rows, byDate, clock]);
  const maxTotal = Math.max(1, ...totals);

  function cellClass(date: string) {
    const cell = byDate.get(date)!;
    const state = cellState(cell, clock);
    const value = cellValue(cell, clock) ?? 0;
    let name = `c ${state}`;
    if ((state === 'count' || state === 'partial') && value > 0) name += ` l${level(value, uppers)}`;
    if (date === selected) name += ' sel';
    if (highlight?.has(date)) name += ' hl';
    return name;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!active) return;
    if (event.key === '[' || event.key === ']') { onYearStep?.(event.key === '[' ? -1 : 1); return; }
    if ((event.key === 'Enter' || event.key === ' ') && onOpen) { event.preventDefault(); onOpen(active); return; }
    const step: Record<string, number> = !upright
      ? { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
      : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let target: string | null = null;
    if (event.key in step) target = shiftDay(active, step[event.key]);
    else if (event.key === 'Home') target = shiftDay(active, -weekday(active));
    else if (event.key === 'End') target = shiftDay(active, 6 - weekday(active));
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const d = new Date(`${active}T00:00:00Z`);
      const month = d.getUTCMonth() + (event.key === 'PageUp' ? -1 : 1);
      const lastDay = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
      target = new Date(Date.UTC(d.getUTCFullYear(), month, Math.min(d.getUTCDate(), lastDay))).toISOString().slice(0, 10);
    } else return;
    event.preventDefault();
    if (target && observed(target) && weekOf(target) >= first && weekOf(target) <= last) { moved.current = true; setFocus(target); }
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    const date = target?.dataset.date;
    if (!date || !observed(date)) { setTip(null); return; }
    if (tip?.date === date) return;
    const box = wrap.current!.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const x = rect.left - box.left + rect.width / 2;
    const edge = x < 140 ? ' left' : x > box.width - 140 ? ' right' : '';
    setTip({ date, x, y: rect.top - box.top, below: rect.top < 72, edge });
  }

  function onClick(event: MouseEvent) {
    const date = (event.target as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset.date;
    if (!date || !observed(date)) return;
    setFocus(date);
    onOpen?.(date);
  }

  const name = `${clockName(clock)}, ${year}`;
  const tipCell = tip ? byDate.get(tip.date) : undefined;
  const activeCell = active ? byDate.get(active) : undefined;

  return (
    <div className={`cal-wrap ${className}`} style={yearStyle(year)}>
      <div ref={wrap} className={`cal${upright ? ' cal--upright' : ''}${weekBars ? ' cal--bars' : ''}${labels ? '' : ' cal--bare'}`}
        style={{ '--weeks': rows.length } as CSSProperties}>
        {labels && <div className="cal-months" aria-hidden="true">
          {monthStarts(year).filter(m => m.week >= first && m.week <= last).map(m =>
            <span key={m.month} style={{ '--w': m.week - first + 1 } as CSSProperties}>{MONTHS[m.month]}</span>)}
        </div>}
        {labels && <div className="cal-days" aria-hidden="true">
          {DAYS.map((day, i) => <span key={day} className={i % 2 ? 'odd' : 'even'}>
            {upright ? <>{day[0]}<span className="rest">{day[1]}</span></> : day}</span>)}
        </div>}
        <div ref={grid} role="grid" aria-label={`Contribution calendar, ${name}`}
          className={`cal-grid${highlight?.size ? ' has-hl' : ''}`}
          onKeyDown={onKeyDown} onFocus={event => {
            const date = (event.target as HTMLElement).dataset.date;
            if (date && date !== active) setFocus(date);
          }} onPointerMove={onPointerMove} onPointerLeave={() => setTip(null)} onClick={onClick}>
          {rows.map((row, r) => (
            <div role="row" key={r} className="cal-row">
              {row.map((date, i) => date
                ? <div key={date} role="gridcell" data-date={date} className={cellClass(date)}
                    tabIndex={date === active ? 0 : observed(date) ? -1 : undefined}
                    aria-selected={date === selected || undefined}
                    aria-label={`${fullDate(date)}, ${cellWords(byDate.get(date)!, clock)}`} />
                : <div key={`b${i}`} role="gridcell" className="c blank" />)}
            </div>
          ))}
        </div>
        {weekBars && <div className="cal-bars" aria-hidden="true">
          {totals.map((total, i) => <span key={i} style={{ '--v': total / maxTotal } as CSSProperties} />)}
        </div>}
        {tip && tipCell && (
          <div className={`cal-tip${tip.below ? ' below' : ''}${tip.edge}`} role="presentation"
            style={{ '--x': `${tip.x}px`, '--y': `${tip.y}px` } as CSSProperties}>
            <strong>{fullDate(tip.date)}</strong> {cellWords(tipCell, clock)}
          </div>
        )}
      </div>
      {live && <p className="cal-live" aria-live="polite">
        {activeCell && active ? <><strong>{fullDate(active)}</strong> · {cellWords(activeCell, clock)}</> : ' '}
      </p>}
    </div>
  );
});

export function CalendarLegend({ year, clock, uppers }: { year: number; clock: Clock; uppers: number[] }) {
  return (
    <div className="legend" style={yearStyle(year)}>
      <p className="legend-title">{clockName(clock)}</p>
      <ul>
        {levelRanges(uppers).map(r => (
          <li key={r.level}><i className={`c count l${r.level}`} />{r.from === r.to ? r.from : `${r.from}–${r.to}`}</li>
        ))}
        <li><i className="c zero" />{clock === 'lagos' ? 'No records' : 'No contributions'}</li>
        <li><i className="c partial l2" />So far</li>
        {clock === 'github' && <li><i className="c unavailable" />Not verified</li>}
        <li><i className="c unobserved" />Not yet observed</li>
      </ul>
    </div>
  );
}
