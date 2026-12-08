import type { ReactNode } from 'react';
import type { CalendarCell } from '../lib/api.ts';
import { cellThresholds, yearStyle } from '../lib/calendar.ts';
import { n } from '../lib/format.ts';
import { useCountUp, useMedia, useSeen } from '../lib/motion.ts';
import { Link, navigate } from '../lib/router.tsx';
import { CalendarGrid } from './CalendarGrid.tsx';
import { Monument } from './Monument.tsx';

export const Arrow = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
);

/** A figure that counts up once when it enters the viewport. The real value is in the text from the first render. */
export function CountUp({ value, className = '' }: { value: number; className?: string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const shown = useCountUp(value, seen);
  return (
    <span ref={ref} className={`num ${className}`}>
      <span className="sr">{n(value)}</span>
      <span aria-hidden="true">{n(shown)}</span>
    </span>
  );
}

/** Every year as its own calendar strip in its own ramp. Thresholds span all years, so strips compare. */
export function ArchiveWall({ years, calendars, orientation = 'auto', highlight, className = '', yearHref = y => `/story/${y}` }: {
  years: number[]; calendars: CalendarCell[][]; orientation?: 'auto' | 'upright'; highlight?: ReadonlySet<string> | null; className?: string;
  yearHref?: (year: number) => string;
}) {
  const uppers = cellThresholds(calendars.flat(), 'github');
  const phone = useMedia('(max-width: 767px)');
  const mode = orientation === 'upright' || phone ? 'upright' : 'horizontal';
  return (
    <div className={`wall wall--${mode} ${className}`}>
      {years.map((year, i) => (
        <div className="wall-strip" key={year} style={yearStyle(year)}>
          <Link className="wall-year num" href={yearHref(year)}>{year}</Link>
          <CalendarGrid year={year} cells={calendars[i]} clock="github" uppers={uppers} labels={false}
            orientation={mode} highlight={highlight}
            onOpen={date => navigate(`/day/${date}`)} />
        </div>
      ))}
    </div>
  );
}

/** The designed close: invitation, one action, and the numeral cropped by the bottom edge. */
export function ClosingFooter({ text, invitation, action, href, year, children }: {
  text: string; invitation: string; action: string; href: string; year?: number; children?: ReactNode;
}) {
  const field = year !== undefined;
  return (
    <footer className={`closing ${field ? 'on-field' : 'on-black'}`} style={field ? yearStyle(year) : undefined}>
      <div className="closing-body">
        <p className="closing-invite">{invitation}</p>
        <Link className="button" href={href}>{action}<Arrow /></Link>
        {children}
      </div>
      <Monument lines={[text]} className="closing-numeral arrives" />
    </footer>
  );
}
