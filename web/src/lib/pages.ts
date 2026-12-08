// One dynamic import per lazy page. App.tsx builds its lazy() components from these; Link preloads them on hover and focus.
// The browser caches each module, so a preload and the later lazy() load share one request.

export const pages = {
  StoryAllTime: () => import('../routes/StoryAllTime.tsx'),
  StoryYear: () => import('../routes/StoryYear.tsx'),
  DayPage: () => import('../routes/DayPage.tsx'),
  ExploreCalendar: () => import('../routes/ExploreCalendar.tsx'),
  ExploreCalendarAll: () => import('../routes/ExploreCalendarAll.tsx'),
  ExploreStack: () => import('../routes/ExploreStack.tsx'),
  ExploreRepositories: () => import('../routes/ExploreRepositories.tsx'),
  ExploreRepository: () => import('../routes/ExploreRepository.tsx'),
  ExploreAnalytics: () => import('../routes/ExploreAnalytics.tsx'),
  ExploreCompare: () => import('../routes/ExploreCompare.tsx'),
  ExploreTimeline: () => import('../routes/ExploreTimeline.tsx')
};

// ponytail: these patterns repeat route() in App.tsx. A missed pattern only skips a preload; the page still loads on click.
const patterns: [RegExp, keyof typeof pages][] = [
  [/^\/story\/all-time$/, 'StoryAllTime'],
  [/^\/story\/\d{4}$/, 'StoryYear'],
  [/^\/day\//, 'DayPage'],
  [/^\/explore\/calendar\/all$/, 'ExploreCalendarAll'],
  [/^\/explore(\/calendar(\/\d{4})?)?$/, 'ExploreCalendar'],
  [/^\/explore\/stack$/, 'ExploreStack'],
  [/^\/explore\/repositories$/, 'ExploreRepositories'],
  [/^\/explore\/repositories\//, 'ExploreRepository'],
  [/^\/explore\/analytics$/, 'ExploreAnalytics'],
  [/^\/explore\/compare/, 'ExploreCompare'],
  [/^\/explore\/timeline$/, 'ExploreTimeline']
];

/** Starts loading the code for the page at this path. Errors are ignored here; the click shows them. */
export function preload(path: string) {
  const hit = patterns.find(([pattern]) => pattern.test(path));
  if (hit) pages[hit[1]]().catch(() => {});
}
