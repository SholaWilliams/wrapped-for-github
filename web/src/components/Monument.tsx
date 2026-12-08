import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ElementType } from 'react';

/**
 * Panchang capitals sized so the widest line fills the container width exactly.
 * The CSS fallback size holds the space until fonts load, so the fit causes no large shift.
 */
export function Monument({ lines, as: Tag = 'p', label, className = '', style, fit: fits = true }: {
  lines: string[]; as?: ElementType; label?: string; className?: string; style?: CSSProperties;
  /** false: the stylesheet sets --fit (for example 40vw stacked digits on phones). */
  fit?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    if (!fits) { element.style.removeProperty('--fit'); return; }
    const fit = () => {
      const width = element.clientWidth;
      if (!width) return;
      element.style.setProperty('--fit', '100px');
      const widest = Math.max(...[...element.querySelectorAll<HTMLElement>('.monument-line')].map(line => line.offsetWidth));
      element.style.setProperty('--fit', `${Math.floor((100 * width) / widest * 100) / 100}px`);
    };
    fit();
    document.fonts.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [lines.join('\n')]);
  return (
    <Tag ref={ref} className={`monument ${className}`} style={style} tabIndex={Tag === 'h1' ? -1 : undefined}>
      <span className="sr">{label ?? lines.join('')}</span>
      {lines.map(line => <span key={line} className="monument-line" aria-hidden="true">{line}</span>)}
    </Tag>
  );
}
