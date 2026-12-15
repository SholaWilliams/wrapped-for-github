// Loopfolio B01: the document root. The header, the page outlet and the audio root. The audio root sits outside the outlet
// and is never rebuilt on a move, so a player placed in it keeps playing from page to page.
import { useEffect, useRef } from 'react';
import { Header } from '../ui/Header.tsx';
import { Home, Method, Privacy, SamplePage } from '../public/pages.tsx';
import { NotFound, Placeholder } from './pages.tsx';
import { PrivateShell } from './PrivateShell.tsx';
import { routeFor } from './routes.ts';
import { navigationKind, usePathname } from './router.tsx';

function PublicPage({ path }: { path: string }) {
  if (path === '/') return <Home />;
  if (path === '/demo') return <SamplePage />;
  if (path === '/how-it-works') return <Method />;
  if (path === '/privacy') return <Privacy />;
  return <Placeholder path={path} />;
}

export function App() {
  const path = usePathname();
  const route = routeFor(path);
  const first = useRef(true);
  const mounted = useRef(String(Date.now())); // Set once. A later render must not change it.

  useEffect(() => {
    document.title = route.title;
    if (first.current) { first.current = false; return; }
    // A move to another page starts at its heading, so a keyboard or screen reader user lands on the new page.
    if (navigationKind === 'push') scrollTo({ top: 0, behavior: 'instant' }); // Back and Forward: the browser restores the scroll.
    if (route.kind !== 'app') document.querySelector<HTMLElement>('[data-heading]')?.focus({ preventScroll: true });
  }, [route.kind, route.path, route.title]);

  return (
    <>
      <a className="skip" href="#content" onClick={event => { event.preventDefault(); document.getElementById('content')?.focus(); }}>Skip to content</a>
      <Header />
      <main id="content" tabIndex={-1}>
        {route.kind === 'app' ? <PrivateShell />
          : route.kind === 'missing' ? <NotFound />
          : <PublicPage path={route.path} />}
      </main>
      <div id="audio-root" aria-hidden="true" data-mounted={mounted.current} />
    </>
  );
}
