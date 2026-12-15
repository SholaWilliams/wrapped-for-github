// Loopfolio B01: the five public URLs and the one private shell. Pure data: no DOM, no React.
// Titles are fixed words. A title or a URL never carries a name, a date, a project or anything from an account.

export type PublicRoute = { kind: 'public'; path: string; title: string; label: string };
type AppRoute = { kind: 'app'; path: '/app'; title: string; label: string };
type MissingRoute = { kind: 'missing'; path: string; title: string; label: string };
export type Route = PublicRoute | AppRoute | MissingRoute;

export const publicRoutes: readonly PublicRoute[] = [
  { kind: 'public', path: '/', title: 'loopfolio · Your year in code', label: 'Home' },
  { kind: 'public', path: '/demo', title: 'Sample · loopfolio', label: 'Sample' },
  { kind: 'public', path: '/how-it-works', title: 'How it works · loopfolio', label: 'How it works' },
  { kind: 'public', path: '/soundtrack', title: 'Soundtrack · loopfolio', label: 'Soundtrack' },
  { kind: 'public', path: '/privacy', title: 'Privacy · loopfolio', label: 'Privacy' }
];

/** The links in the public header. Home is the wordmark and the sample is reached from the home page. */
export const headerLinks = publicRoutes.filter(route => ['/how-it-works', '/soundtrack', '/privacy'].includes(route.path));

export const appRoute: AppRoute = { kind: 'app', path: '/app', title: 'App · loopfolio', label: 'App' };
const missing: MissingRoute = { kind: 'missing', path: '', title: 'Page not found · loopfolio', label: 'Page not found' };

/** One trailing slash is allowed. Every other path, including /app/anything, is not a page yet. */
export function routeFor(pathname: string): Route {
  const path = pathname.length > 1 && pathname.endsWith('/') && !pathname.endsWith('//') ? pathname.slice(0, -1) : pathname;
  if (path === '/app') return appRoute;
  return publicRoutes.find(route => route.path === path) ?? { ...missing, path };
}
