import { Component, Suspense, lazy, use, useEffect } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from '../lib/api.ts';
import { Link, focusPending, headingFocused, navigate, usePath } from '../lib/router.tsx';
import Landing from '../routes/Landing.tsx';
import NotFound from '../routes/NotFound.tsx';

const StoryAllTime = lazy(() => import('../routes/StoryAllTime.tsx'));
const StoryYear = lazy(() => import('../routes/StoryYear.tsx'));
const ExploreCalendar = lazy(() => import('../routes/ExploreCalendar.tsx'));
const ExploreStack = lazy(() => import('../routes/ExploreStack.tsx'));
const ExploreCalendarAll = lazy(() => import('../routes/ExploreCalendarAll.tsx'));
const ExploreRepositories = lazy(() => import('../routes/ExploreRepositories.tsx'));
const ExploreRepository = lazy(() => import('../routes/ExploreRepository.tsx'));
const ExploreAnalytics = lazy(() => import('../routes/ExploreAnalytics.tsx'));
const ExploreCompare = lazy(() => import('../routes/ExploreCompare.tsx'));
const ExploreTimeline = lazy(() => import('../routes/ExploreTimeline.tsx'));
const DayPage = lazy(() => import('../routes/DayPage.tsx'));
const Search = lazy(() => import('../components/Search.tsx'));

function Redirect({ to }: { to: () => Promise<string> }) {
  const target = use(to());
  useEffect(() => navigate(target, { replace: true }), [target]);
  return null;
}
const latestCalendar = () => api.years().then(years => `/explore/calendar/${years[years.length - 1]}`);
const latestPair = () => api.years().then(years => `/explore/compare/${years[years.length - 2]}/${years[years.length - 1]}`);

function route(path: string): ReactNode {
  let m: RegExpExecArray | null;
  if (path === '/') return <Landing />;
  if (path === '/story/all-time') return <StoryAllTime />;
  if ((m = /^\/story\/(\d{4})$/.exec(path))) return <StoryYear year={Number(m[1])} />;
  if ((m = /^\/day\/(\d{4}-\d{2}-\d{2})$/.exec(path))) return <DayPage date={m[1]} />;
  if (path === '/explore' || path === '/explore/calendar') return <Redirect to={latestCalendar} />;
  if (path === '/explore/calendar/all') return <ExploreCalendarAll />;
  if ((m = /^\/explore\/calendar\/(\d{4})$/.exec(path))) return <ExploreCalendar year={Number(m[1])} />;
  if (path === '/explore/stack') return <ExploreStack />;
  if (path === '/explore/repositories') return <ExploreRepositories />;
  if ((m = /^\/explore\/repositories\/([1-9]\d{0,15})$/.exec(path))) return <ExploreRepository id={Number(m[1])} />;
  if (path === '/explore/analytics') return <ExploreAnalytics />;
  if (path === '/explore/compare') return <Redirect to={latestPair} />;
  if ((m = /^\/explore\/compare\/(\d{4})\/(\d{4})$/.exec(path))) return <ExploreCompare a={Number(m[1])} b={Number(m[2])} />;
  if (path === '/explore/timeline') return <ExploreTimeline />;
  return <NotFound />;
}

/** Moves focus to the new page's heading after a navigation, once the route has rendered. */
function FocusHeading() {
  useEffect(() => {
    if (!focusPending) return;
    const heading = document.querySelector<HTMLElement>('main h1');
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    headingFocused();
  });
  return null;
}

const MESSAGES: Record<string, ReactNode> = {
  SERVER_NOT_RUNNING: <>The history server is not running. Start it with <code>npm.cmd run serve</code>.</>,
  HISTORY_UNAVAILABLE: <>The history database could not be opened. Run <code>npm.cmd run sync</code>, then restart the server.</>
};

class RouteBoundary extends Component<{ children: ReactNode; path: string }, { error: unknown; path: string }> {
  state = { error: null as unknown, path: this.props.path };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  static getDerivedStateFromProps(props: { path: string }, state: { path: string }) {
    return props.path === state.path ? null : { error: null, path: props.path };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const code = error instanceof ApiError ? error.message : 'INTERNAL';
    if (code === 'NOT_FOUND' || code === 'INVALID_REQUEST') return <NotFound />;
    return (
      <section className="page-message">
        <h1>{code in MESSAGES ? 'The archive is not available' : 'Something failed while reading the archive.'}</h1>
        {code in MESSAGES && <p>{MESSAGES[code]}</p>}
        <button type="button" className="button" onClick={() => this.setState({ error: null })}>Try again</button>
      </section>
    );
  }
}

function RunStateBanner() {
  const snapshot = use(api.snapshot());
  if (snapshot.runState === 'complete') return null;
  return <p className="banner" role="status">The latest sync is {snapshot.runState}. Figures may change after it completes.</p>;
}

function Skeleton() {
  return <div className="skeleton" aria-busy="true"><span className="sr" aria-live="polite">Loading</span></div>;
}

export function App() {
  const path = usePath();
  const section = path.startsWith('/explore') || path.startsWith('/day/') ? 'explore' : path.startsWith('/story') ? 'story' : '';
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <Link href="/" className="wordmark">Wrapped</Link>
        <nav aria-label="Main">
          <Link href="/story/all-time" aria-current={section === 'story' ? 'page' : undefined}>Story</Link>
          <Link href="/explore" aria-current={section === 'explore' ? 'page' : undefined}>Explore</Link>
          <Suspense fallback={null}><RouteBoundary path="search"><Search /></RouteBoundary></Suspense>
        </nav>
      </header>
      <Suspense fallback={null}><RouteBoundary path="banner"><RunStateBanner /></RouteBoundary></Suspense>
      <main id="main">
        <RouteBoundary path={path}>
          <Suspense fallback={<Skeleton />}>
            {route(path)}
            <FocusHeading />
          </Suspense>
        </RouteBoundary>
      </main>
    </>
  );
}
