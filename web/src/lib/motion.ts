import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

const query = matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => query.matches;

const medias = new Map<string, { media: MediaQueryList; subscribe: (listener: () => void) => () => void }>();
export function useMedia(text: string) {
  if (!medias.has(text)) {
    const media = matchMedia(text);
    medias.set(text, { media, subscribe: listener => {
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    } });
  }
  const { media, subscribe } = medias.get(text)!;
  return useSyncExternalStore(subscribe, () => media.matches);
}
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');

/** True once the element has entered the viewport. A missing observer leaves the finished state. */
export function useSeen<T extends Element>(threshold = 0.4) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); observer.disconnect(); } }, { threshold });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen, threshold]);
  return [ref, seen] as const;
}

/** Counts from 0 to the value once, over 900 ms. Reduced motion shows the value at once. */
export function useCountUp(value: number, start: boolean) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce || !start) { if (reduce) setShown(value); return; }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - began) / 900);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, start, reduce]);
  return shown;
}
