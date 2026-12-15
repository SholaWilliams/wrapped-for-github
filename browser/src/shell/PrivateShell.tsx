// Loopfolio B01: the private shell at /app. One URL, many local places. Each place has an opaque handle in the browser
// history entry, so Back and reload behave, and the address bar never holds anything about an account.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';
import { createHandleStore, entryPlace } from './places.ts';
import { requestBack } from './router.tsx';
import type { Place } from './places.ts';
import { chapters, daysOf, longDate } from './synthetic.ts';

// Memory only. A reload empties it, which is how a lost place is detected.
const handles = createHandleStore();

type State = { status: 'ready'; handle: string; place: Place } | { status: 'lost' };
/** restore: the user came back to a place. arrive: a new place. overlay: a dialog opened over the same place. */
type Arrival = 'arrive' | 'restore' | 'overlay';

function fromHistory(): State {
  const handle = (history.state as { handle?: unknown } | null)?.handle;
  if (handle === undefined) {
    // A fresh visit to /app: give this history entry a place of its own.
    const fresh = handles.save(entryPlace);
    // A clean address and a clean entry: an inbound query, hash or extra state is not carried into the shell.
    history.replaceState({ handle: fresh }, '', '/app');
    return { status: 'ready', handle: fresh, place: { ...entryPlace } };
  }
  const place = handles.read(handle);
  if (place) return { status: 'ready', handle: handle as string, place };
  history.replaceState(history.state, '', '/app'); // The safe entry shows no inbound query or hash either.
  return { status: 'lost' };
}

export function PrivateShell() {
  const [state, setReactState] = useState<State>(fromHistory);
  // The latest state, readable from handlers and listeners without waiting for a render.
  const live = useRef(state);
  const arrival = useRef<Arrival>('arrive');
  const setState = useCallback((next: State) => { live.current = next; setReactState(next); }, []);

  // The shell puts the scroll back itself, from the place it remembers. Other pages leave it to the browser.
  useEffect(() => {
    history.scrollRestoration = 'manual';
    return () => { history.scrollRestoration = 'auto'; };
  }, []);

  useEffect(() => {
    // The focus effect below runs when the handle changes, so a menu opening or closing (same handle) moves nothing.
    const sync = () => { arrival.current = 'restore'; setState(fromHistory()); };
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, [setState]);

  // After a change of place: restore focus and scroll when the user came back, or start at the heading when they arrived.
  // It runs when the place changes, not when something inside it does: a slider step must keep the focus where it is.
  const place = state.status === 'ready' ? state.place : null;
  const placeKey = state.status === 'ready' ? state.handle : 'lost';
  useEffect(() => {
    if (arrival.current === 'overlay') return; // The dialog takes focus itself, and the page behind stays where it is.
    if (arrival.current === 'restore' && place) {
      // A day dialog takes focus itself. Only the page behind it goes back to where it was.
      if (place.day) { scrollTo({ top: place.scroll, behavior: 'instant' }); return; }
      if (place.focus) document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(place.focus)}"]`)?.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>('[data-heading]')?.focus({ preventScroll: true });
      scrollTo({ top: place.scroll, behavior: 'instant' });
    } else {
      document.querySelector<HTMLElement>('[data-heading]')?.focus({ preventScroll: true });
      scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((patch: Partial<Place>, options: { replace?: boolean; focusFrom?: string } = {}) => {
    const current = live.current;
    if (current.status !== 'ready') return;
    // Remember where this place was left, so Back can put the user there again.
    handles.update(current.handle, { scroll: scrollY, ...(options.focusFrom ? { focus: options.focusFrom } : {}) });
    const overlay = Object.keys(patch).every(key => key === 'day');
    // A dialog opens over the same page, so its place keeps the scroll: Forward then reopens it where it was.
    const next: Place = { ...current.place, ...patch, focus: null, scroll: overlay ? scrollY : 0 };
    // The store follows the history stack: a replace frees the handle it replaces, a push frees what Forward could have reached.
    const handle = options.replace ? handles.replace(current.handle, next) : handles.push(current.handle, next);
    history[options.replace ? 'replaceState' : 'pushState']({ handle }, '');
    arrival.current = overlay ? 'overlay' : 'arrive';
    setState({ status: 'ready', handle, place: next });
  }, [setState]);

  /** A change that stays in the same history entry, such as the week slider. */
  const adjust = (patch: Partial<Place>) => {
    const current = live.current;
    if (current.status !== 'ready') return;
    handles.update(current.handle, patch);
    setState({ ...current, place: { ...current.place, ...patch } });
  };

  if (state.status === 'lost') {
    return (
      <section className="page" role="region" aria-labelledby="lost-title">
        <p className="eyebrow"><span className="square" aria-hidden="true" />Safe entry</p>
        <h1 id="lost-title" data-heading tabIndex={-1}>We could not restore that place.</h1>
        <p className="lede">The page was reloaded, or the place expired. Nothing was lost and no data was changed. Start again from the beginning.</p>
        <div className="actions">
          <button type="button" className="pill" onClick={() => {
            const handle = handles.save(entryPlace);
            history.replaceState({ handle }, '');
            arrival.current = 'arrive';
            setState({ status: 'ready', handle, place: { ...entryPlace } });
          }}>Start from the beginning</button>
        </div>
      </section>
    );
  }

  const current = state.place;
  if (current.view === 'entry') {
    return (
      <section className="page" aria-labelledby="entry-title">
        <p className="eyebrow"><span className="square" aria-hidden="true" />Your edition</p>
        <h1 id="entry-title" className="display" data-heading tabIndex={-1}>Make it yours.</h1>
        <p className="lede">Connecting a GitHub account is not built yet. Look around with synthetic chapters: they are test content for this shell, not anyone's data.</p>
        <div className="actions">
          <button type="button" className="pill" data-focus-id="open-chapters" onClick={() => go({ view: 'chapters' }, { focusFrom: 'open-chapters' })}>Open synthetic chapters <Icon name="next" /></button>
        </div>
      </section>
    );
  }

  if (current.view === 'chapters') {
    return (
      <section className="page" aria-labelledby="chapters-title">
        <p className="eyebrow"><span className="square" aria-hidden="true" />Synthetic · test content</p>
        <h1 id="chapters-title" data-heading tabIndex={-1}>Chapters</h1>
        <ol className="chapter-list">
          {chapters.map((chapter, index) => (
            <li key={chapter.id}>
              <button type="button" data-focus-id={`chapter-${index}`} onClick={() => go({ view: 'chapter', chapter: index, day: null, week: 0 }, { focusFrom: `chapter-${index}` })}>
                <span className="mono">{String(index + 1).padStart(2, '0')}</span>
                <span className="chapter-name">{chapter.title}</span>
                <span className="chapter-fact">{chapter.fact}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    );
  }

  return <ChapterView place={current} go={go} adjust={adjust} />;
}

function ChapterView({ place, go, adjust }: {
  place: Place;
  go: (patch: Partial<Place>, options?: { replace?: boolean; focusFrom?: string }) => void;
  adjust: (patch: Partial<Place>) => void;
}) {
  const chapter = chapters[place.chapter];
  const all = daysOf(chapter);
  const week = all.slice(place.week * 7, place.week * 7 + 7);
  const selected = place.day ? all.find(day => day.date === place.day) : undefined;
  const start = useRef<{ x: number; y: number } | null>(null);

  const move = useCallback((step: number) => {
    const target = place.chapter + step;
    if (target >= 0 && target < chapters.length) go({ chapter: target, day: null, week: 0 }, { replace: true });
  }, [place.chapter, go]);

  // Arrow keys change chapter, except where the arrows already mean something: fields, sliders and dialogs.
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.defaultPrevented || place.day) return;
      if (!(event.target instanceof HTMLElement) || event.target.closest('input,textarea,select,dialog')) return;
      if (event.key === 'ArrowRight') move(1);
      else if (event.key === 'ArrowLeft') move(-1);
      else return;
      event.preventDefault();
    }
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [move, place.day]);

  const swipe = {
    onTouchStart(event: TouchEvent) {
      const point = event.touches[0];
      // A touch that starts on the slider, or inside a dialog, is not a swipe between chapters.
      start.current = event.touches.length === 1 && !(event.target as HTMLElement).closest('input, dialog') ? { x: point.clientX, y: point.clientY } : null;
    },
    onTouchCancel() { start.current = null; },
    onTouchEnd(event: TouchEvent) {
      const origin = start.current;
      start.current = null;
      if (!origin || event.touches.length) return;
      const dx = event.changedTouches[0].clientX - origin.x;
      const dy = event.changedTouches[0].clientY - origin.y;
      if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.7) return;
      move(dx < 0 ? 1 : -1);
    }
  };

  return (
    <div className="stage" {...swipe}>
      <div className="stage-top mono"><span>Synthetic · test content</span><span>{String(place.chapter + 1).padStart(2, '0')} / {String(chapters.length).padStart(2, '0')}</span></div>
      <div className="stage-body">
        <h1 className="display" data-heading tabIndex={-1}>{chapter.title}</h1>
        <p className="lede">{chapter.fact}</p>
        <ol className="week" aria-label={`Week ${place.week + 1} of 4`}>
          {week.map(day => (
            <li key={day.date}>
              <button type="button" className="cell" data-focus-id={`cell-${day.date}`} aria-label={`${longDate(day.date)}: ${day.native} contributions`}
                onClick={() => go({ day: day.date }, { focusFrom: `cell-${day.date}` })}>
                <span className="cell-day">{new Date(day.date).getUTCDate()}</span>
                <span className="cell-count mono">{day.native}</span>
              </button>
            </li>
          ))}
        </ol>
        <label className="slider">
          <span className="mono">Week</span>
          <input type="range" min={0} max={3} step={1} value={place.week} aria-valuetext={`Week ${place.week + 1} of 4`}
            onChange={event => adjust({ week: Number(event.target.value) })} />
        </label>
      </div>
      <div className="stage-bottom">
        <button type="button" className="text-action mono" data-focus-id="all-chapters" onClick={() => go({ view: 'chapters', day: null }, { focusFrom: 'all-chapters' })}><Icon name="back" /> Chapters</button>
        <div className="step-buttons">
          <button type="button" className="icon-button" aria-label="Previous chapter" disabled={place.chapter === 0} onClick={() => move(-1)}><Icon name="prev" /></button>
          <button type="button" className="pill" disabled={place.chapter === chapters.length - 1} onClick={() => move(1)}>Next <Icon name="next" /></button>
        </div>
      </div>
      <Dialog open={!!selected} className="day" labelledBy="day-title" onClose={requestBack}>
        {selected && (
          <>
            <h2 id="day-title">{longDate(selected.date)}</h2>
            <dl>
              <dt>Calendar</dt><dd>{selected.native} contributions</dd>
              <dt>Local records</dt><dd>{selected.records}</dd>
            </dl>
            <p className="note">Synthetic test content. The calendar count and the local records are separate totals.</p>
            <button type="button" className="pill pill-quiet" onClick={requestBack}>Close</button>
          </>
        )}
      </Dialog>
    </div>
  );
}
