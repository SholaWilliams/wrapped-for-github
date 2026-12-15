import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Mark, Record, Spiral, Ensemble, makePoster, colours, orange, paper } from './art.tsx';
import {
  days,
  activeDays,
  contributions,
  months,
  highlight,
  stats,
  formatDate,
  level,
  duration,
  scenes,
} from './year.ts';
import { useStoryControls } from './controls.ts';
import { usePlayer } from './player.ts';

const total = contributions.toLocaleString('en-US');
const timeCode = (t: number) => '0:' + String(Math.floor(t)).padStart(2, '0');
const pad = (n: number) => String(n).padStart(2, '0');
type Panel =
  | 'How it works'
  | 'Soundtrack'
  | 'Privacy'
  | 'Calendar'
  | 'Chapters'
  | 'Why this title?'
  | 'Poster'
  | 'Project records'
  | 'Menu';
const info: Panel[] = ['How it works', 'Soundtrack', 'Privacy'];
function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    play: 'M6 3L21 12L6 21Z',
    pause: 'M6 4V20H9V4ZM15 4V20H18V4Z',
    arrow: 'M3 12H21M13 4L21 12L13 20',
    back: 'M21 12H3M11 4L3 12L11 20',
    close: 'M5 5L19 19M5 19L19 5',
    menu: 'M3 7H21M3 17H21',
    speaker: 'M3 9H7L12 5V19L7 15H3ZM16 8Q20 12 16 16M19 5Q26 12 19 19',
    muted: 'M3 9H7L12 5V19L7 15H3ZM16 9L22 15M22 9L16 15',
    sound: 'M3 10V14M7.5 6V18M12 3V21M16.5 7V17M21 10V14',
    repeat: 'M17 2L21 6L17 10M21 6H8A5 5 0 0 0 3 11M7 22L3 18L7 14M3 18H16A5 5 0 0 0 21 13',
    expand: 'M4 10V4H10M14 4H20V10M20 14V20H14M10 20H4V14',
    shrink: 'M10 4V10H4M14 4V10H20M20 14H14V20M4 14H10V20',
    prev: 'M15 5L8 12L15 19',
    next: 'M9 5L16 12L9 19',
    more: 'M4 12h2M11 12h2M18 12h2',
    down: 'M12 3V21M4 13L12 21L20 13',
  };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeWidth={name === 'more' ? 3 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={['play', 'pause'].includes(name) ? 'currentColor' : 'none'}
      />
    </svg>
  );
}
function Month({ index, choose }: { index: number; choose: (n: number) => void }) {
  const d = days[index],
    m = d.date.getUTCMonth(),
    first = days.indexOf(months[m][0]);
  return (
    <div className="month">
      <div className="row">
        <button aria-label="Previous month" disabled={!m} onClick={() => choose(first - 1)}>
          <Icon name="back" />
        </button>
        <span className="mono">
          {d.date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} / 2025
        </span>
        <button aria-label="Next month" disabled={m === 11} onClick={() => choose(first + months[m].length)}>
          <Icon name="arrow" />
        </button>
      </div>
      <h3>{d.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', timeZone: 'UTC' })}</h3>
      <div className="grid">
        {'SMTWTFS'.split('').map((w, i) => (
          <small key={i}>{w}</small>
        ))}
        {months[m].map((day, i) => (
          <button
            key={i}
            style={i === 0 ? { gridColumnStart: day.date.getUTCDay() + 1 } : {}}
            aria-label={formatDate(day.date) + ', ' + day.contributions + ' contributions'}
            aria-pressed={day === d}
            data-week={
              Math.floor((months[m][0].date.getUTCDay() + i) / 7) ===
              Math.floor((months[m][0].date.getUTCDay() + index - first) / 7)
                ? 'selected'
                : undefined
            }
            className={'l' + level(day.contributions)}
            onClick={() => choose(first + i)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <b>
        {d.contributions} GitHub {d.contributions === 1 ? 'contribution' : 'contributions'}
      </b>
    </div>
  );
}
function Calendar({ index, choose }: { index: number; choose: (n: number) => void }) {
  const d = days[index];
  return (
    <>
      <Month index={index} choose={choose} />
      <h3>{d.records.reduce((a, b) => a + b)} project records</h3>
      <p>
        {d.records
          .map((v, i) => v + ' ' + (v === 1 ? stats[i].kind.slice(0, -1) : stats[i].kind))
          .join(' · ')}
      </p>
      <p>
        GitHub counts contributions on its calendar. The project list uses Lagos time. The dates and counting
        rules differ.
      </p>
      <button className="link" onClick={() => choose(highlight)}>
        Go to 12 November
      </button>
    </>
  );
}
function Dialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="row">
          <h2 id="dialog-title">{title}</h2>
          <button aria-label="Close" className="round" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const Sleeve = React.memo(Ensemble);
const Vinyl = React.memo(Record);
const grooves = Array.from({ length: 13 }, (_, i) => (
  <circle key={i} cx="50" cy="50" r={8 + i * 3.4} fill="none" stroke="currentColor" strokeWidth="1.62" />
));
function App() {
  const p = usePlayer(),
    n = p.scene,
    home = n < 0;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [date, setDate] = useState(highlight);
  const [poster, setPoster] = useState('');
  const [posterError, setPosterError] = useState(false);
  const heading = useRef<HTMLElement>(null);
  const fact = stats[n - 2];
  const open = (name: Panel) => {
    if (name !== 'Soundtrack') p.hold();
    setPanel(name);
    if (name === 'Poster' && !poster)
      makePoster()
        .then(setPoster)
        .catch(() => setPosterError(true));
  };
  const go = (i: number) => {
    setPanel(null);
    p.navigate(i);
  };
  const choose = (day: number) => {
    setDate(day);
    open('Calendar');
  };
  const toDay = () => choose(highlight);
  const next = () => (n === 7 ? open('Poster') : go(n + 1));
  const previous = () => go(n - 1);
  const controls = useStoryControls(!home && !panel, p.playing, previous, next, p.toggle);
  const play = () => {
    setPanel(null);
    p.story();
  };
  useEffect(() => {
    if (!home && !p.automatic) heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [n]);
  const links = info.map((item) => (
    <button key={item} onClick={() => open(item)}>
      {item}
    </button>
  ));
  const colour = home
    ? paper
    : n === 0
      ? orange
      : n === 1
        ? '#94b6ff'
        : n === 6
          ? '#cef356'
          : n === 7
            ? paper
            : colours[n - 2];
  const autoControl = (
    <button
      className="auto"
      aria-pressed={p.automatic}
      disabled={n === 7}
      aria-label="Auto-advance"
      title="Advance chapters with the music"
      onClick={p.toggleAuto}
    >
      <span className="switch" aria-hidden="true" />
      <span>
        Auto<span className="long-label">-advance</span>
      </span>
    </button>
  );
  const pulse = (
    <span className="meter" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
  const playButton = (
    <button className="round primary" aria-label={p.playing ? 'Pause' : 'Play'} onClick={p.toggle}>
      <Icon name={p.playing ? 'pause' : 'play'} />
    </button>
  );
  const repeatButton = (
    <button
      className="round repeat"
      aria-label="Repeat"
      title={p.repeat ? 'Repeat on' : 'Repeat off'}
      disabled={p.silent}
      aria-pressed={!p.silent && p.repeat}
      onClick={p.toggleRepeat}
    >
      <Icon name="repeat" />
    </button>
  );
  const muteButton = (
    <button
      className="round"
      disabled={p.silent}
      aria-label={p.mute ? 'Unmute' : 'Mute'}
      onClick={p.toggleMute}
    >
      <Icon name={p.mute ? 'muted' : 'speaker'} />
    </button>
  );
  const volumeControl = (
    <label className="volume">
      Volume
      <input
        type="range"
        min="0"
        max="1"
        step=".05"
        value={p.volume}
        disabled={p.silent}
        onChange={(e) => p.changeVolume(+e.target.value)}
      />
    </label>
  );
  const miniPlayer = (
    <div className="mini">
      {playButton}
      {pulse}
      <span>{p.silent ? 'Silent playback' : 'Eastender'}</span>
      {muteButton}
      {repeatButton}
    </div>
  );
  return (
    <div className={'page ' + (home ? 'home' : 'story')} style={{ '--base': colour } as React.CSSProperties}>
      <audio
        ref={p.player}
        src="./media/eastender.mp3"
        preload="none"
        loop={p.repeat}
        muted={p.mute}
        onPause={p.interrupt}
      />
      <header className="row">
        <button className="logo" aria-label="Loopfolio home" onClick={() => go(-1)}>
          <Mark />
          loopfolio
        </button>
        {home ? (
          <>
            <nav>{links}</nav>
            <button className="pill small" onClick={() => go(0)}>
              Explore year <Icon name="arrow" />
            </button>
            <button className="phone round" aria-label="Menu" onClick={() => open('Menu')}>
              <Icon name="menu" />
            </button>
          </>
        ) : (
          <>
            <div className="progress" aria-label={'Chapter ' + (n + 1) + ' of 8'} role="group">
              {scenes.map((chapter, index) => (
                <button
                  key={chapter.at}
                  aria-current={index === n ? 'step' : undefined}
                  className={index <= n ? 'read' : ''}
                  aria-label={'Go to ' + chapter.title}
                  title={chapter.title}
                  onClick={() => go(index)}
                >
                  <span />
                </button>
              ))}
            </div>
            <div className="tools">
              {autoControl}
              {controls.canExpand && (
                <button
                  type="button"
                  className="round expand"
                  aria-label={controls.fullscreen ? 'Exit full screen' : 'Full screen'}
                  onClick={controls.expand}
                >
                  <Icon name={controls.fullscreen ? 'shrink' : 'expand'} />
                </button>
              )}
              <button aria-label="Chapters" className="chapters" onClick={() => open('Chapters')}>
                <span>Chapters</span> {pad(n + 1)} / 08 <Icon name="menu" />
              </button>
            </div>
          </>
        )}
      </header>
      {!home && (
        <>
          <button
            className="edge left"
            aria-label={n === 0 ? 'Back to home' : 'Previous chapter'}
            onClick={previous}
          >
            <Icon name="prev" />
          </button>
          <button
            className="edge right"
            aria-label={n === 7 ? 'Preview image' : 'Next chapter'}
            onClick={next}
          >
            <Icon name="next" />
          </button>
        </>
      )}
      {home && p.started && miniPlayer}
      {home ? (
        <main className="hero">
          <div className="intro">
            <div className="mono tag">2025 sample edition</div>
            <h1>
              Your year
              <br />
              in code<em>.</em>
              <br />
              Press play<em>.</em>
            </h1>
            <p>Explore a fictional year on GitHub with music by Jaz2Kristos. No sign-in required.</p>
            <div className="actions">
              <button className="pill" onClick={play}>
                <Icon name="play" />
                Play story <small>0:38</small>
              </button>
              <button className="link" onClick={toDay}>
                Pick a day <Icon name="arrow" />
              </button>
            </div>
          </div>
          <button className="art" aria-label="Play the 2025 sample story" onClick={play}>
            <Vinyl />
          </button>
        </main>
      ) : (
        <main className={'scene scene' + n} key={n} tabIndex={-1} ref={heading} {...controls.swipe}>
          <div className="copy">
            <div className="mono">Ayo Okafor / 2025 sample</div>
            {n === 0 ? (
              <>
                <h1>
                  20
                  <br />
                  25
                </h1>
                <p>
                  {total} GitHub contributions.
                  <br />
                  {activeDays} active days.
                </p>
                <button className="link" onClick={toDay}>
                  Explore the calendar <Icon name="arrow" />
                </button>
              </>
            ) : n === 1 ? (
              <>
                <h1>
                  One day
                  <br />
                  stood out.
                </h1>
                <p>On 12 November, Ayo made 46 contributions. That was the highest count of the year.</p>
                <button className="link" onClick={toDay}>
                  Inspect this day <Icon name="arrow" />
                </button>
              </>
            ) : fact ? (
              <>
                <h1>{fact.total}</h1>
                <h2>{fact.kind}</h2>
                <p>
                  Ayo{' '}
                  {['made commits', 'opened pull requests', 'submitted reviews', 'published releases'][n - 2]}{' '}
                  on {fact.dates} dates.
                </p>
                <button className="link" onClick={() => open('Project records')}>
                  See the records <Icon name="arrow" />
                </button>
              </>
            ) : n === 6 ? (
              <>
                <h1>
                  The
                  <br />
                  Ensemble
                </h1>
                <p>
                  Four parts made the year. Ayo wrote code, opened pull requests, reviewed changes and
                  published releases.
                </p>
                <button className="link" onClick={() => open('Why this title?')}>
                  Why this title? <Icon name="arrow" />
                </button>
              </>
            ) : (
              <>
                <h1>
                  Keep the
                  <br />
                  record.
                </h1>
                <p>
                  Eastender by Jaz2Kristos
                  <br />
                  <i>In the Beginning</i> · 2:15–2:53
                </p>
                <div className="actions">
                  <button className="pill" onClick={() => open('Poster')}>
                    Preview poster
                  </button>
                  <button className="link" onClick={play}>
                    Replay
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="visual">
            {n === 0 ? (
              <div className="turntable">
                <Spiral />
              </div>
            ) : n === 1 ? (
              <Month index={highlight} choose={choose} />
            ) : fact ? (
              <svg className="rings" viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="49" fill="#f7f4ea" />
                {Array.from({ length: n - 1 }, (_, i) => (
                  <path
                    key={i}
                    fill={colours[i]}
                    stroke="currentColor"
                    strokeWidth=".75"
                    d="M 50 50 L 50 1 A 49 49 0 0 1 99 50 Z"
                    transform={'rotate(' + i * 90 + ' 50 50)'}
                  />
                ))}
                <g>{grooves}</g>
                <circle cx="50" cy="50" r="12" fill="currentColor" />
                <circle cx="50" cy="50" r="1.6" fill="#f7f4ea" />
              </svg>
            ) : (
              <Sleeve />
            )}
          </div>
        </main>
      )}
      {home ? (
        <footer className="strip">
          <button onClick={toDay}>
            <span className="mono">365 days</span>
            <strong>Every square tells a story.</strong>
            <span className="heat" aria-hidden="true">
              {days.map((d, i) => (
                <span key={i} className={'l' + level(d.contributions)} />
              ))}
            </span>
            <Icon name="arrow" />
          </button>
        </footer>
      ) : (
        <footer className={'dock' + (controls.idle ? ' idle' : '')} aria-label="Music player">
          <div className="transport">
            {playButton}
            <button className="track" aria-label="Soundtrack" onClick={() => open('Soundtrack')}>
              {pulse}
              <span>
                {p.silent ? 'Silent playback' : 'Eastender'}
                <small>{p.silent ? 'Audio unavailable' : 'Jaz2Kristos'}</small>
              </span>
            </button>
            <div className="scrub">
              <input
                aria-label="Playback time"
                type="range"
                min="0"
                max={duration}
                step=".01"
                value={p.time}
                style={{ '--played': (p.time / duration) * 100 + '%' } as React.CSSProperties}
                onChange={(e) => p.jump(+e.target.value)}
              />
              <span>{timeCode(p.time)} / 0:38</span>
            </div>
            {muteButton}
            {repeatButton}
            <button className="round" aria-label="Playback settings" onClick={() => open('Soundtrack')}>
              <Icon name="more" />
            </button>
          </div>
          <button
            className="wake"
            aria-label="Show player"
            onClick={() => document.querySelector<HTMLButtonElement>('.transport .primary')?.focus()}
          >
            {pulse}
          </button>
        </footer>
      )}
      {panel && (
        <Dialog key={panel} title={panel} close={() => setPanel(null)}>
          {panel !== 'Soundtrack' && (p.started || panel === 'Calendar' || !home) && miniPlayer}
          {panel === 'Menu' && <div className="list">{links}</div>}
          {panel === 'Calendar' && <Calendar index={date} choose={setDate} />}
          {panel === 'How it works' && (
            <>
              <p>
                Ayo Okafor is a fictional developer. Each coloured square shows a day in 2025. Darker squares
                show more GitHub contributions.
              </p>
              <p>
                Play the story or use the arrows to read at your own pace. When you open a day, the music
                continues. Turn on Auto-advance to move to the next chapter with the music.
              </p>
              <button className="pill" onClick={() => go(0)}>
                Explore year <Icon name="arrow" />
              </button>
            </>
          )}
          {panel === 'Privacy' && (
            <>
              <p>This demo uses fictional data. It does not connect to GitHub or read your local archive.</p>
              <p>The browser creates the poster on your device. You choose whether to save it.</p>
            </>
          )}
          {panel === 'Soundtrack' && (
            <>
              <h3>Eastender</h3>
              <p>
                Jaz2Kristos · <i>In the Beginning</i>
                <br />
                Brass passage · 2:15–2:53
              </p>
              {miniPlayer}
              {!home && autoControl}
              {p.silent ? (
                <p>Audio is unavailable. You can play the story in silence.</p>
              ) : (
                <>
                  {volumeControl}
                  <p>
                    {p.repeat
                      ? 'Repeat is on. The music fades and starts again after 38 seconds.'
                      : 'Repeat is off. The music stops after 38 seconds.'}
                  </p>
                </>
              )}
              <p>Use the arrows to explore at your own pace. Turn on Auto-advance to follow the music.</p>
              {home && (
                <button
                  className="pill"
                  onClick={() => {
                    go(0);
                    if (!p.playing) p.toggle();
                  }}
                >
                  Listen as you explore
                </button>
              )}
            </>
          )}
          {panel === 'Chapters' && (
            <div className="list">
              {scenes.map((s, i) => (
                <button key={i} onClick={() => go(i)} aria-current={i === n ? 'step' : undefined}>
                  {pad(i + 1)}　{s.title}
                </button>
              ))}
              <button onClick={() => go(-1)}>Home</button>
            </div>
          )}
          {panel === 'Why this title?' && (
            <>
              <p>
                This sample title describes one year. Each of four kinds of work has at least five records on
                three or more dates.
              </p>
              {stats.map((s) => (
                <p key={s.kind}>
                  {s.total} {s.kind} on {s.dates} dates
                </p>
              ))}
              <button className="link" onClick={() => go(7)}>
                Go to the sleeve <Icon name="arrow" />
              </button>
            </>
          )}
          {panel === 'Project records' && fact && (
            <>
              <p>
                {fact.total} {fact.kind} on {fact.dates} dates in Lagos time. Select a date to see all
                records.
              </p>
              <div className="list">
                {days.map(
                  (d, i) =>
                    d.records[n - 2] > 0 && (
                      <button key={i} onClick={() => choose(i)}>
                        {formatDate(d.date)} <b>{d.records[n - 2]}</b>
                      </button>
                    ),
                )}
              </div>
            </>
          )}
          {panel === 'Poster' &&
            (poster ? (
              <>
                <img
                  src={poster}
                  alt={
                    'Sample 2025 sleeve. The Ensemble. ' +
                    total +
                    ' contributions, ' +
                    activeDays +
                    ' active days, four kinds of work.'
                  }
                />
                <a className="pill" href={poster} download="loopfolio-2025.png">
                  Save PNG <Icon name="down" />
                </a>
              </>
            ) : (
              <p>{posterError ? 'Could not prepare this image.' : 'Preparing poster…'}</p>
            ))}
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
