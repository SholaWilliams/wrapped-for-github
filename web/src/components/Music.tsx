// Background music control (reports/public-release-plan.md R9). Off until the user presses Play.
import { useEffect, useId, useRef, useState } from 'react';
import { GENRES } from '../lib/music/genres.ts';
import { Player } from '../lib/music/engine.ts';
import { loadPrefs, savePrefs } from '../lib/music/prefs.ts';

const NoteIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
  </svg>
);

export default function Music() {
  const id = useId();
  const [prefs, setPrefs] = useState(loadPrefs);
  const [playing, setPlaying] = useState(false);
  const player = useRef<Player | null>(null);
  useEffect(() => savePrefs(prefs), [prefs]);

  // Created inside the click: browsers only start audio after a user gesture.
  const toggle = async () => {
    const p = (player.current ??= new Player(prefs.genre, prefs.volume));
    if (playing) { setPlaying(false); await p.pause(); } else { setPlaying(true); await p.play(); }
  };
  const pick = (genre: string) => { setPrefs(s => ({ ...s, genre })); player.current?.setGenre(genre); };
  const turn = (volume: number) => { setPrefs(s => ({ ...s, volume })); player.current?.setVolume(volume); };

  return (
    <>
      <button type="button" className="music-button" popoverTarget={`${id}-panel`} aria-label={playing ? 'Music, playing' : 'Music'}>
        <NoteIcon />
        {playing && <span className="music-eq" aria-hidden="true"><i /><i /><i /></span>}
      </button>
      <div id={`${id}-panel`} popover="auto" className="music-panel" aria-label="Music">
        <button type="button" className="button" onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
        <fieldset className="segmented music-genres">
          <legend>Genre</legend>
          {GENRES.map(g => (
            <label key={g.id}>
              <input type="radio" name={`${id}-genre`} value={g.id} checked={prefs.genre === g.id} onChange={() => pick(g.id)} />
              <span>{g.name}</span>
            </label>
          ))}
        </fieldset>
        <label className="music-volume">
          <span className="note">Volume</span>
          <input type="range" min="0" max="1" step="0.05" value={prefs.volume} onChange={e => turn(Number(e.target.value))} />
        </label>
      </div>
    </>
  );
}
