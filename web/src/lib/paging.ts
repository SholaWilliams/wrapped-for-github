import { useEffect, useState } from 'react';
import { reducedMotion } from './motion.ts';

const typing = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])');

/**
 * Chapter counter and keyboard paging (storyboard §3.1). `ids` lists the chapters that render, in order.
 * J / PageDown go to the next chapter, K / PageUp to the previous one.
 */
export function useChapters(ids: string[]) {
  const [index, setIndex] = useState(0);
  const key = ids.join();
  useEffect(() => {
    const sections = () => ids.map(id => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    const current = () => {
      let at = 0;
      sections().forEach((el, i) => { if (el.getBoundingClientRect().top <= innerHeight * 0.4) at = i; });
      return at;
    };
    const update = () => setIndex(current());
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
      if (typing(event.target) || document.querySelector('dialog[open]')) return;
      const step = event.key === 'j' || event.key === 'J' || event.key === 'PageDown' ? 1
        : event.key === 'k' || event.key === 'K' || event.key === 'PageUp' ? -1 : 0;
      if (!step) return;
      const list = sections();
      const target = list[current() + step];
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    };
    update();
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    addEventListener('keydown', onKey);
    return () => { removeEventListener('scroll', update); removeEventListener('resize', update); removeEventListener('keydown', onKey); };
  }, [key]);
  return { index, active: ids[Math.min(index, ids.length - 1)], total: ids.length };
}
