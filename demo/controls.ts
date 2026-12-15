import { useEffect, useRef, useState } from 'react';
import type { TouchEvent } from 'react';

export function useStoryControls(
  active: boolean,
  playing: boolean,
  previous: () => void,
  next: () => void,
  toggle: () => void,
) {
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [canExpand, setCanExpand] = useState(document.fullscreenEnabled);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const sync = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  async function expand() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setCanExpand(false);
    }
  }
  useEffect(() => {
    setIdle(false);
    if (!active || !playing) return;
    let timer = 0;
    const wake = () => {
      clearTimeout(timer);
      setIdle(false);
      timer = window.setTimeout(() => setIdle(true), 3600);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [active, playing]);

  useEffect(() => {
    if (!active) return;
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest('input,dialog,textarea,select')
      )
        return;
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') previous();
      else if (e.code === 'Space' && !e.target.closest('a,button')) toggle();
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active, next, previous, toggle]);

  const swipe = {
    onTouchStart(e: TouchEvent) {
      const point = e.touches[0];
      start.current = e.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
    },
    onTouchCancel() {
      start.current = null;
    },
    onTouchEnd(e: TouchEvent) {
      const origin = start.current;
      start.current = null;
      if (!origin || !active || e.touches.length) return;
      const dx = e.changedTouches[0].clientX - origin.x;
      const dy = e.changedTouches[0].clientY - origin.y;
      if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.7) return;
      if (e.cancelable) e.preventDefault();
      if (dx < 0) next();
      else previous();
    },
  };
  return { idle: playing && idle, fullscreen, canExpand, expand, swipe };
}
