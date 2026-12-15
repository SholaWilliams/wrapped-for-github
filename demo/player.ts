import { useEffect, useRef, useState } from 'react';
import { duration, scenes, sceneAt } from './year.ts';
import { accent, nextCue } from './cues.ts';

declare const __ATTACKS__: string;
const lastScene = scenes.length - 1;

export function usePlayer() {
  const player = useRef<HTMLAudioElement>(null);
  const [scene, setScene] = useState(-1);
  const [automatic, setAutomatic] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [mute, setMute] = useState(false);
  const [volume, setVolume] = useState(0.65);
  const [repeat, setRepeat] = useState(true);
  const [silent, setSilent] = useState(false);
  const [time, setTime] = useState(0);
  const clock = useRef({ seconds: 0, lap: 0, chapter: -1, next: Infinity });
  const attempt = useRef(0);
  const c = clock.current;

  function show(chapter: number) {
    c.chapter = chapter;
    setScene(chapter);
  }
  function hold() {
    c.next = Infinity;
    setAutomatic(false);
  }
  function follow(minimumHold = 0) {
    c.next = nextCue(c.lap + c.seconds, minimumHold);
    setAutomatic(true);
  }
  function animate() {
    const style = player.current!.parentElement!.style;
    const elapsed = c.lap + c.seconds;
    style.setProperty('--spin', elapsed * 14 + 'deg');
    style.setProperty('--turn', elapsed * 3 - 8 + 'deg');
    style.setProperty('--hit', String(accent(__ATTACKS__, c.seconds)));
    style.setProperty('--echo', String(accent(__ATTACKS__, c.seconds - 0.085)));
  }
  function seek(t: number) {
    c.lap = 0;
    c.seconds = t;
    setTime(t);
    if (!silent) player.current!.currentTime = t;
    animate();
  }
  function jump(t: number) {
    seek(t);
    if (automatic) {
      show(sceneAt(t));
      if (c.chapter === lastScene) hold();
      else follow();
    }
  }
  function pause() {
    attempt.current++;
    player.current!.pause();
    setPlaying(false);
  }
  function resume() {
    const audio = player.current!;
    const request = ++attempt.current;
    if (c.seconds >= duration || audio.ended) {
      seek(0);
      if (automatic) follow();
    }
    setStarted(true);
    setPlaying(true);
    if (!silent) {
      audio.volume = volume;
      audio.play().catch(() => {
        if (request === attempt.current) setSilent(true);
      });
    }
  }
  function story() {
    show(0);
    seek(0);
    follow();
    resume();
  }
  function navigate(chapter: number) {
    hold();
    show(chapter);
  }
  function advance() {
    const absolute = c.lap + c.seconds;
    while (absolute >= c.next) {
      if (c.chapter >= lastScene) {
        hold();
        break;
      }
      show(c.chapter + 1);
      if (c.chapter === lastScene) {
        hold();
        break;
      }
      c.next = nextCue(c.next);
    }
  }
  useEffect(() => {
    if (!playing) return;
    const audio = player.current!;
    let last = performance.now(),
      frame = 0;
    const tick = (now: number) => {
      const t = silent ? Math.min(duration, c.seconds + (now - last) / 1000) : audio.currentTime;
      last = now;
      // Native audio looping preserves the fades already encoded in the excerpt.
      if (t < c.seconds - duration / 2) c.lap += duration;
      c.seconds = t;
      advance();
      animate();
      setTime(Math.floor(t * 10) / 10);
      if ((silent && t >= duration) || (!silent && audio.ended)) {
        setPlaying(false);
        hold();
      } else frame = requestAnimationFrame(tick);
    };
    // Leave the native audio element alone. Only the visual clock needs to stop.
    const visibilityChanged = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;

      last = performance.now();
      if (!silent) {
        // One or more loops may have elapsed. Start a fresh cue schedule at the
        // current phrase without seeking or skipping any unread chapters.
        c.lap = 0;
        c.seconds = audio.currentTime;
        if (audio.ended) {
          setTime(duration);
          setPlaying(false);
          hold();
          return;
        }
        if (Number.isFinite(c.next)) follow(1.2);
      }
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    if (!document.hidden) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [playing, silent]);
  return {
    player,
    scene,
    time,
    automatic,
    started,
    playing,
    mute,
    volume,
    repeat,
    silent,
    hold,
    navigate,
    story,
    jump,
    toggle: () => (playing ? pause() : resume()),
    toggleAuto: () => (automatic ? hold() : follow(1.2)),
    toggleRepeat: () => setRepeat((v) => !v),
    toggleMute: () => {
      if (volume === 0) {
        setVolume(0.65);
        player.current!.volume = 0.65;
        setMute(false);
      } else setMute((v) => !v);
    },
    changeVolume: (v: number) => {
      setVolume(v);
      player.current!.volume = v;
      setMute(!v);
    },
    interrupt: () => {
      const audio = player.current!;
      if (audio.paused && !audio.ended && !silent && !audio.error) setPlaying(false);
    },
  };
}
