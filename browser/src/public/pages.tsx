// Loopfolio B02: the public entrance. Home, method, privacy and a self-contained sample drawn from the fictional 2025 year.
// Connection actions stay hidden until a real connection is tested. No account, analytics or external request is used.
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Record } from './art.tsx';
import { CalendarBody, Month, recordsText } from './Calendar.tsx';
import { Link, requestBack } from '../shell/router.tsx';
import { days, months, highlight, level, formatDate, activeDays, contributions } from './year.ts';
import './public.css';

type CalendarState = { calendar?: boolean; sampleDay?: unknown } | null;

export function Home() {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(highlight);
  // The dialog owns one history entry, so Back closes it before it leaves the page. A reload starts closed and
  // removes that entry, so no duplicate Home step stays behind.
  useEffect(() => {
    if ((history.state as CalendarState)?.calendar) history.back();
    const sync = () => setOpen((history.state as CalendarState)?.calendar === true);
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, []);
  const openCalendar = () => {
    setDay(highlight);
    if (!(history.state as CalendarState)?.calendar) history.pushState({ calendar: true }, '');
    setOpen(true);
  };
  const closeCalendar = () => { if ((history.state as CalendarState)?.calendar) requestBack(); else setOpen(false); };
  return (
    <section className="public-home">
      <div className="home-hero">
        <div className="home-intro">
          <p className="eyebrow"><span className="square" aria-hidden="true" />2025 sample edition</p>
          <h1 className="home-title" data-heading tabIndex={-1}>Your year <span>in code<em>.</em></span> <span>Press play<em>.</em></span></h1>
          <p className="home-promise">Loopfolio turns a year of GitHub activity into a record you can play, explore and keep. Try the fictional 2025 sample in your browser.</p>
          <div className="actions">
            <Link href="/demo" className="pill">Try a sample <Icon name="arrow" /></Link>
            <button type="button" className="text-link" onClick={openCalendar}>Pick a day <Icon name="arrow" /></button>
          </div>
        </div>
        <div className="home-art"><Record /></div>
      </div>
      <footer className="home-strip">
        <button type="button" className="strip-button" onClick={openCalendar} aria-label="Open the sample 2025 calendar">
          <span className="mono">365 days</span>
          <strong>Every square tells a story.</strong>
          <span className="heat" aria-hidden="true">
            {days.map((d, i) => <span key={i} className={'l' + level(d.contributions)} />)}
          </span>
          <Icon name="down" />
        </button>
      </footer>
      <Dialog open={open} className="calendar" labelledBy="calendar-title" onClose={closeCalendar}>
        <CalendarBody index={day} onChoose={setDay} onClose={closeCalendar} />
      </Dialog>
    </section>
  );
}

function savedDay(): number {
  const raw = (history.state as CalendarState)?.sampleDay;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < days.length ? raw : highlight;
}

export function SamplePage() {
  const [day, setDay] = useState(savedDay);
  // A same-page hash step can move through entries while the page stays mounted. Keep the day in step with the entry.
  useEffect(() => {
    const sync = () => setDay(savedDay());
    addEventListener('popstate', sync);
    addEventListener('hashchange', sync);
    return () => { removeEventListener('popstate', sync); removeEventListener('hashchange', sync); };
  }, []);
  const choose = (next: number) => {
    setDay(next);
    // The chosen fictional day belongs to this history entry, so Back to the sample restores it.
    history.replaceState({ sampleDay: next }, '');
  };
  const d = days[day];
  const total = d.records.reduce((a, b) => a + b, 0);
  return (
    <section className="public-sample">
      <div className="sample-copy">
        <p className="eyebrow"><span className="square" aria-hidden="true" />Sample year / 2025</p>
        <h1 className="sample-title" data-heading tabIndex={-1}>One day <span>stood out.</span></h1>
        <p className="sample-promise" aria-live="polite" aria-atomic="true">On {formatDate(d.date)}, Ayo made {d.contributions} {d.contributions === 1 ? 'contribution' : 'contributions'}. Pick a square to see another day.</p>
        <p className="sample-summary mono">Fictional · {contributions.toLocaleString('en-US')} contributions · {activeDays} active days</p>
        <Link href="/how-it-works" className="text-link">How the year is counted <Icon name="arrow" /></Link>
      </div>
      <div className="sample-art">
        <div className="sample-card">
          <Month index={day} onChoose={choose} />
          <div className="sample-card-facts" aria-live="polite" aria-atomic="true">
            <p><b>{d.contributions} GitHub {d.contributions === 1 ? 'contribution' : 'contributions'}</b> · {formatDate(d.date)}</p>
            <p className="sample-records">{total} local {total === 1 ? 'record' : 'records'} · {recordsText(d.records)}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const acts: [string, string, string][] = [
  ['01', 'Choose your year', 'Pick one year and a time zone. The fictional 2025 sample works without an account.'],
  ['02', 'Watch the calendar fill', 'GitHub counts fill the calendar first. Local records keep their own dates and zone. Line changes count only measured commits, and coverage names what was checked and what is missing.'],
  ['03', 'Keep a piece of it', 'The plan is to preview the record sleeve and save a copy to your device. This build has no download yet.']
];

export function Method() {
  const monthly = months.map(month => month.reduce((sum, d) => sum + d.contributions, 0));
  const peak = monthly.reduce((best, value, i) => (value > monthly[best] ? i : best), 0);
  const monthName = months[peak][0].date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  const monthShort = months.map(month => month[0].date.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }));
  const max = Math.max(...monthly);
  return (
    <section className="public-page method-page">
      <div className="method-copy">
        <p className="eyebrow"><span className="square" aria-hidden="true" />How it works</p>
        <h1 className="method-title" data-heading tabIndex={-1}>A year in <span>three acts.</span></h1>
        <ol className="acts">
          {acts.map(([n, title, body]) => (
            <li key={n}>
              <span className="mono">{n}</span>
              <div><h2>{title}</h2><p>{body}</p></div>
            </li>
          ))}
        </ol>
        <div className="actions">
          <Link href="/demo" className="pill">Try a sample <Icon name="arrow" /></Link>
        </div>
      </div>
      <div className="method-art">
        <figure className="chart-panel">
          <div className="chart-sheet">
            <div className="chart-head mono"><span>Sample / 2025</span></div>
            <h2 className="chart-month" aria-hidden="true">{monthName}</h2>
            <div className="chart-scroll">
              <div className="chart-plot" aria-hidden="true">
                <div className="chart-bars">
                  {monthly.map((value, i) => (
                    <div key={i} className={'bar' + (i === peak ? ' peak' : '')} style={{ '--value': value / max } as CSSProperties}>
                      <span className="bar-value">{value}</span>
                      <span className="bar-fill" />
                    </div>
                  ))}
                </div>
                <div className="bar-months">
                  {monthShort.map((name, i) => <span key={i}>{name}</span>)}
                </div>
              </div>
            </div>
            <p className="chart-caption">{monthly[peak]} contributions in one month.</p>
            <div className="chart-foot mono" aria-hidden="true"><span>{monthName} / 2025</span><span>Fictional sample</span></div>
            <figcaption className="sr-only">
              Fictional 2025 sample. {monthName} has the highest count, {monthly[peak]} contributions. Monthly counts:{' '}
              {monthly.map((value, i) => `${new Date(Date.UTC(2025, i, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} ${value}`).join(', ')}.
            </figcaption>
          </div>
        </figure>
      </div>
    </section>
  );
}

const privacyPoints: [string, string, string][] = [
  ['01', 'At sign-in', 'There is no live sign-in in this build. The practice screen in the app is fictional and contacts no server. A future relay will exchange the login code and pass back a token without saving it.'],
  ['02', 'While you explore', 'This build reads only the fictional sample inside your browser. Accounts, tokens and history are not loaded. A future build will read GitHub directly from this tab.'],
  ['03', 'When you leave', 'Nothing is saved in this build. A saved year will stay in this browser until you erase it or the browser evicts it. Revoking Loopfolio in GitHub settings is separate from erasing local data.'],
  ['04', 'When you share', 'No poster tool exists in this build. When it arrives, your browser will create the poster on your device only when you ask, and you choose whether to save it. No public profile is created.']
];

export function Privacy() {
  return (
    <section className="public-page privacy-page">
      <div className="privacy-copy">
        <p className="eyebrow"><span className="square" aria-hidden="true" />Privacy</p>
        <h1 className="privacy-title" data-heading tabIndex={-1}>Where your <span>data goes.</span></h1>
        <p className="privacy-lede">Your history will travel directly from GitHub to this browser.</p>
        <div className="flow-band" aria-hidden="true"><span>GitHub</span><Icon name="arrow" /><span>This browser</span></div>
        <p className="flow-note">Planned sign-in path. This build does not connect to GitHub.</p>
      </div>
      <div className="privacy-points">
        <ol>
          {privacyPoints.map(([n, title, body]) => (
            <li key={n}>
              <span className="mono">{n}</span>
              <div><h2>{title}</h2><p>{body}</p></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
