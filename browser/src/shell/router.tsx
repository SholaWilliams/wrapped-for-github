// Loopfolio B01: a small History API router for one document. Real links work without it (direct visits, new tabs);
// this only makes in-app moves keep the page, so the audio root is never rebuilt.
import { useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { routeFor } from './routes.ts';

const listeners = new Set<() => void>();
export const notify = () => listeners.forEach(listener => listener());
/** How the last move happened. A move back or forward lets the browser put the scroll back. */
export let navigationKind: 'push' | 'pop' = 'push';
addEventListener('popstate', () => { backPending = false; navigationKind = 'pop'; notify(); });

// One Back per surface: two close requests before the browser has moved (a double click, a click then Escape) are one.
let backPending = false;
export function requestBack() {
  if (backPending) return;
  backPending = true;
  history.back();
  setTimeout(() => { backPending = false; }, 400); // If the browser had nowhere to go, do not stay blocked.
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };

export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);

// The menu is a surface like any other: it owns one history entry, so Back closes it first.
const menuIsOpen = () => (history.state as { menu?: boolean } | null)?.menu === true;
export const useMenuOpen = () => useSyncExternalStore(subscribe, menuIsOpen);
// An open menu is not restored by a reload: the page starts with the menu closed.
if (menuIsOpen()) { const { menu: _menu, ...rest } = history.state as { menu: boolean }; history.replaceState(rest, ''); }

// A path that is not a page, such as /app/callback before the sign-in task builds it, keeps no query and no hash:
// a protocol code or state must not sit in the address bar or the history. This runs before the first render.
if (routeFor(location.pathname).kind === 'missing' && (location.search || location.hash)) history.replaceState(history.state, '', location.origin + location.pathname); // Full URL: a path of //host/x would read as another host.

export function openMenu() {
  // Only the place's handle is carried over. Nothing else that was in the entry is copied.
  const handle = (history.state as { handle?: unknown } | null)?.handle;
  history.pushState(handle === undefined ? { menu: true } : { handle, menu: true }, '');
  notify();
}
export function closeMenu() { if (menuIsOpen()) requestBack(); }

export function navigate(to: string) {
  const url = new URL(to, location.href);
  // Same address: no second entry for it. If the menu is open, choosing the page you are on just closes the menu.
  if (url.href === location.href) { closeMenu(); return; }
  navigationKind = 'push';
  // A move out of the open menu replaces the menu's entry, so Back does not return to an open menu.
  history[menuIsOpen() ? 'replaceState' : 'pushState'](null, '', url);
  notify();
}

/** A link to a page of this app. It is for paths on this origin only. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  };
  const here = location.pathname.replace(/(.)\/$/, '$1');
  return <a href={href} aria-current={href === here ? 'page' : undefined} onClick={click} {...rest} />;
}
