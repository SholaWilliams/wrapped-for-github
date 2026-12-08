import { use } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { RepoName } from '../components/Stack.tsx';
import { api } from '../lib/api.ts';
import type { RepositoryAnalytics } from '../lib/api.ts';
import { lagosDate, n, plural, shortDate, zoneName } from '../lib/format.ts';
import { Link, setSearch, useSearch } from '../lib/router.tsx';
import { Segmented } from './ExploreCalendar.tsx';
import '../styles/explore-a.css';


type Key = 'name' | 'visibility' | 'records' | 'commits' | 'prs' | 'reviews' | 'first' | 'latest' | 'span';
const COLUMNS: [Key, string, boolean][] = [
  ['name', 'Repository', false], ['visibility', 'Visibility', false], ['records', 'Records', true], ['commits', 'Contributed commits', true],
  ['prs', 'Pull requests', true], ['reviews', 'Reviews', true], ['first', 'First activity', false], ['latest', 'Latest activity', false], ['span', 'Span in days', true]
];
const value = (r: RepositoryAnalytics, k: Key): string | number | null => ({
  name: r.fullName.toLowerCase(), visibility: r.visibility, records: r.counts.totalRecords, commits: r.counts.contributedCommits,
  prs: r.counts.pullRequests, reviews: r.counts.reviews, first: r.activityRange?.firstUtc ?? null, latest: r.activityRange?.latestUtc ?? null,
  span: r.observedSpanDays
}[k]);

export default function ExploreRepositories() {
  const { mostActive, longestHistory } = use(api.repositories());
  const years = use(api.years());
  const q = useSearch('q') ?? '';
  const sortParam = useSearch('sort') ?? '';
  const view = useSearch('view') === 'history' ? 'history' : 'active';
  const desc = sortParam.startsWith('-');
  const sortKey = COLUMNS.find(([k]) => k === sortParam.replace('-', ''))?.[0] ?? null;

  const all = view === 'history' ? longestHistory : mostActive;
  const needle = q.trim().toLowerCase();
  const filtered = all.filter(r => r.fullName.toLowerCase().includes(needle));
  const rows = sortKey ? [...filtered].sort((a, b) => {
    const x = value(a, sortKey), y = value(b, sortKey);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // empty values last
    return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
  }) : filtered;

  const sortBy = (k: Key) => setSearch('sort', sortKey === k ? (desc ? null : `-${k}`) : k);
  const date = (utc: string | null) => utc ? shortDate(lagosDate(utc)) : 'None recorded';

  return (
    <div className="explore">
      <div className="explore-bar"><p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Repositories</p></div>
      <ExploreNav active="repositories" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      <div className="explore-body xp-body">
        <div className="explore-main xp-main">
          <h1 className="xp-title">Repositories</h1>
          <p className="note">Records are stored activity on {zoneName()} dates. Dates are the first and latest stored record.</p>
          <div className="controls">
            <Segmented legend="Order" name="view" value={view} onChange={v => setSearch('view', v === 'active' ? null : v)}
              options={[['active', 'Most active'], ['history', 'Longest history']]} />
            <label className="xp-filter">Filter by name
              <input type="search" value={q} onChange={e => setSearch('q', e.target.value || null)} />
            </label>
          </div>
          <p className="note xp-count" role="status">{needle ? `${n(rows.length)} of ${plural(all.length, 'repository', 'repositories')}` : plural(all.length, 'repository', 'repositories')}</p>
          <div className="table-scroll">
            <table className="data">
              <caption className="sr">Repositories, {view === 'history' ? 'longest history first' : 'most records first'}</caption>
              <thead><tr>{COLUMNS.map(([k, label, right]) => (
                <th key={k} scope="col" className={right ? 'num' : undefined} aria-sort={sortKey === k ? (desc ? 'descending' : 'ascending') : undefined}>
                  <button type="button" className="xp-sort" onClick={() => sortBy(k)}>{label}</button>
                </th>
              ))}</tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <th scope="row"><Link href={`/explore/repositories/${r.id}`}><RepoName name={{ fullName: r.fullName, visibility: r.visibility }} /></Link></th>
                    <td>{r.visibility.toLowerCase() === 'private' ? 'Private' : 'Public'}</td>
                    <td className="num">{n(r.counts.totalRecords)}</td><td className="num">{n(r.counts.contributedCommits)}</td>
                    <td className="num">{n(r.counts.pullRequests)}</td><td className="num">{n(r.counts.reviews)}</td>
                    <td>{date(r.activityRange?.firstUtc ?? null)}</td><td>{date(r.activityRange?.latestUtc ?? null)}</td>
                    <td className="num">{r.observedSpanDays === null ? 'None recorded' : n(r.observedSpanDays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p className="note">No repository matches that name.</p>}
        </div>
      </div>
    </div>
  );
}
