import { useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { reducedMotion } from './motion.ts';

// ponytail: a History API router. Move to a router library only if nested layouts or loaders become necessary.

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
addEventListener('popstate', notify);
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };

export const useLocation = () => useSyncExternalStore(subscribe, () => location.pathname + location.search);
export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
export const useSearch = (key: string) => useSyncExternalStore(subscribe, () => new URLSearchParams(location.search).get(key));

/** Set by navigate(); the next page heading takes focus once it mounts. */
export let focusPending = false;
export const headingFocused = () => { focusPending = false; };

export function navigate(to: string, { replace = false } = {}) {
  const url = new URL(to, location.href);
  const samePage = url.pathname === location.pathname;
  const go = () => {
    history[replace ? 'replaceState' : 'pushState'](null, '', url);
    if (!samePage) { scrollTo(0, 0); focusPending = true; }
    notify();
  };
  // Page changes cross-fade through the View Transitions API where it exists; query changes do not animate.
  if (!samePage && document.startViewTransition && !reducedMotion()) document.startViewTransition(() => flushSync(go));
  else go();
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  };
  const current = href === location.pathname ? 'page' : undefined;
  return <a href={href} aria-current={current} onClick={click} {...rest} />;
}

/** Updates one query parameter without leaving the page. */
export function setSearch(key: string, value: string | null) {
  const url = new URL(location.href);
  if (value === null) url.searchParams.delete(key); else url.searchParams.set(key, value);
  navigate(url.pathname + url.search, { replace: true });
}
