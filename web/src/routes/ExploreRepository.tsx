import { use } from 'react';
import type { CSSProperties } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { FrameworkLineUp, LanguageBar, RepoName } from '../components/Stack.tsx';
import { api } from '../lib/api.ts';
import type { ActivityKind } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { fullDate, lagosTime, n, plural, recordFigure, zoneName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { mainFrameworks, programmingShares } from '../lib/stack.ts';
import { lagosDate } from '../lib/format.ts';
import '../styles/explore-a.css';

const KINDS: [ActivityKind, string][] = [
  ['authoredCommits', 'Authored commits'], ['coauthoredCommits', 'Co-authored commits'], ['pullRequests', 'Pull requests'],
  ['reviews', 'Reviews'], ['issues', 'Issues'], ['releases', 'Releases']
];

const instant = (utc: string) => `${fullDate(lagosDate(utc))}, ${lagosTime(utc)} ${zoneName()} time`;

export default function ExploreRepository({ id }: { id: number }) {
  const repo = use(api.repository(id));
  const comp = use(api.compositionRepository(id));
  const years = use(api.years());
  const shares = programmingShares(comp.total);
  const frameworks = mainFrameworks(comp.total);
  const byYear = repo.activityByYear.filter(y => y.counts.totalRecords > 0);
  const max = Math.max(1, ...byYear.map(y => y.counts.totalRecords));
  const range = repo.activityRange;

  return (
    <div className="explore">
      <div className="explore-bar">
        <p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> <Link href="/explore/repositories">Repositories</Link> <span aria-hidden="true">/</span> {repo.fullName.split('/').pop()}</p>
      </div>
      <ExploreNav active="repositories" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      <div className="explore-body xp-body">
        <div className="explore-main xp-main">
          <h1 className="xp-title"><RepoName name={repo} /></h1>
          <p className="note">{repo.inLatestRun ? 'In the latest sync' : 'Retained from an earlier sync'}</p>

          <section className="xp-section" aria-label="Records per year">
            <h2>Records per year</h2>
            {byYear.length ? <>
              <ol className="xp-years">
                {byYear.map(y => (
                  <li key={y.year} style={{ ...yearStyle(y.year), '--v': y.counts.totalRecords / max } as CSSProperties}>
                    <Link href={`/story/${y.year}`}>{y.year}</Link>
                    <span className="xp-bar" role="img" aria-label={`${y.year}: ${plural(y.counts.totalRecords, 'record')}`}><i /></span>
                    <span className="num">{n(y.counts.totalRecords)}</span>
                  </li>
                ))}
              </ol>
              <details className="as-table">
                <summary>Show as table</summary>
                <table>
                  <caption className="sr">Records per year in this repository, on {zoneName()} dates</caption>
                  <thead><tr><th scope="col">Year</th><th scope="col" className="num">Records</th><th scope="col" className="num">Contributed commits</th></tr></thead>
                  <tbody>{byYear.map(y => <tr key={y.year}><th scope="row">{y.year}</th><td className="num">{n(y.counts.totalRecords)}</td><td className="num">{n(y.counts.contributedCommits)}</td></tr>)}</tbody>
                </table>
              </details>
            </> : <p className="note">None recorded.</p>}
          </section>

          <section className="xp-section" aria-label="Totals">
            <h2>Totals</h2>
            <dl className="xp-figures">
              {KINDS.map(([kind, label]) => (
                <div key={kind}><dt>{label}</dt><dd className="num">{recordFigure(repo.counts[kind], repo.coverage.activity[kind].status)}</dd></div>
              ))}
            </dl>
          </section>

          <section className="xp-section" aria-label="Languages and frameworks">
            <h2>Languages and frameworks</h2>
            {shares.length ? <>
              <LanguageBar shares={shares} caption="Programming languages in this repository by lines changed" />
              <p className="note">Lines changed by you. Bulk imports and excluded files are left out.</p>
            </> : <>
              <p className="note">No code lines are measured for this repository.</p>
              {repo.languages.languages.length > 0 && <>
                <p className="note">Code in the repository as it is today</p>
                <ul className="lang-legend">{repo.languages.languages.slice(0, 6).map(l => <li key={l.language}>{l.language} <span className="num">{l.share === null ? "" : `${Math.round(l.share * 100)}%`}</span></li>)}</ul>
              </>}
            </>}
            {frameworks.length > 0 && <>
              <FrameworkLineUp frameworks={frameworks} />
              <p className="note">Exposure counts commits in repositories that used the framework.</p>
            </>}
          </section>

          <section className="xp-section" aria-label="Activity dates">
            <h2>First and latest activity</h2>
            {range ? (
              <dl className="xp-when">
                <div><dt>First activity</dt><dd>{instant(range.firstUtc)}</dd></div>
                <div><dt>Latest activity</dt><dd>{instant(range.latestUtc)}</dd></div>
                <div><dt>Span</dt><dd>{repo.observedSpanDays === null ? 'None recorded' : plural(repo.observedSpanDays, 'day')}</dd></div>
              </dl>
            ) : <p className="note">None recorded.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
