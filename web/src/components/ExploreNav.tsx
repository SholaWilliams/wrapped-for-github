import { Link } from '../lib/router.tsx';

export type ExploreSection = 'calendar' | 'stack' | 'repositories' | 'analytics' | 'compare' | 'timeline';

const SECTIONS: [ExploreSection, string, string][] = [
  ['calendar', 'Calendar', '/explore'], ['analytics', 'Analytics', '/explore/analytics'], ['stack', 'Stack', '/explore/stack'],
  ['repositories', 'Repositories', '/explore/repositories'], ['compare', 'Compare', '/explore/compare'], ['timeline', 'Timeline', '/explore/timeline']
];

/** Sub-navigation shared by every explorer page. calendarHref keeps the current year when one is open. */
export function ExploreNav({ active, calendarHref }: { active: ExploreSection; calendarHref?: string }) {
  return (
    <nav className="subnav" aria-label="Explorer">
      {SECTIONS.map(([key, label, href]) => (
        <Link key={key} href={key === 'calendar' && calendarHref ? calendarHref : href} aria-current={active === key ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
