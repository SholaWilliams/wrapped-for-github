import { use } from 'react';
import type { CSSProperties } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { RepoName } from '../components/Stack.tsx';
import { api } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { n, plural, recordFigure, shortDate, zoneName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { lagosDate } from '../lib/format.ts';
import '../styles/explore-a.css';

export default function ExploreTimeline() {
  const years = use(api.years());
  const periods = use(api.periods());
  const { mostActive } = use(api.repositories());
  const first = (r: (typeof mostActive)[number]) => r.activityRange ? lagosDate(r.activityRange.firstUtc) : null;
  const top = mostActive.filter(r => r.activityRange).sort((a, b) => b.counts.totalRecords - a.counts.totalRecords).slice(0, 10);
  const t0 = Date.UTC(years[0], 0, 1), t1 = Date.UTC(years[years.length - 1] + 1, 0, 1);
  const at = (utc: string) => (Date.parse(utc) - t0) / (t1 - t0);
  const tick = years.filter((_, i) => i % 2 === 0 || years.length < 6);

  return (
    <div className="explore">
      <div className="explore-bar"><p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Timeline</p></div>
      <ExploreNav active="timeline" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      <div className="explore-body xp-body">
        <div className="explore-main xp-main">
          <h1 className="xp-title">Engineering timeline</h1>
          <p className="note">One row per year, oldest first. Contributions use GitHub dates. Commits and projects use records on {zoneName()} time.</p>

          <ol className="xp-tl" aria-label="Years">
            {years.map((year, i) => {
              const p = periods[i];
              const cal = p.calendar;
              const began = mostActive.filter(r => first(r)?.slice(0, 4) === String(year));
              return (
                <li key={year} style={yearStyle(year)}>
                  <Link className="xp-tl-year" href={`/story/${year}`}>{year}</Link>
                  <dl>
                    <div><dt>Contributions</dt><dd className="num">{cal.contributions === null ? 'Not verified'
                      : <>{n(cal.contributions)}{cal.status === 'partial' && <span className="note"> So far</span>}</>}</dd></div>
                    <div><dt>Contributed commits</dt><dd className="num">{recordFigure(p.activity.contributedCommits, p.coverage.activity.authoredCommits.status)}</dd></div>
                    <div><dt>Repositories</dt><dd className="num">{n(p.repositoryCount)}</dd></div>
                    <div className="xp-began"><dt>Projects that began</dt><dd>{began.length ? (
                      <ul>{began.map(r => <li key={r.id}><Link href={`/explore/repositories/${r.id}`}><RepoName name={r} /></Link></li>)}</ul>
                    ) : 'None recorded'}</dd></div>
                  </dl>
                </li>
              );
            })}
          </ol>

          <section className="xp-section" aria-label="Project spans">
            <h2>Project spans</h2>
            <p className="note">The ten repositories with the most records, from first to latest activity.</p>
            <div className="xp-axis" aria-hidden="true">
              {tick.map(y => <span key={y} style={{ left: `${at(`${y}-01-01T00:00:00Z`) * 100}%` }}>{y}</span>)}
            </div>
            <ul className="xp-spans">
              {top.map(r => {
                const a = r.activityRange!;
                return (
                  <li key={r.id}>
                    <Link href={`/explore/repositories/${r.id}`}><RepoName name={r} /></Link>
                    <span className="xp-track" role="img" aria-label={`${r.fullName}: ${shortDate(lagosDate(a.firstUtc))} to ${shortDate(lagosDate(a.latestUtc))}`}>
                      <i style={{ '--a': at(a.firstUtc), '--b': at(a.latestUtc) } as CSSProperties} />
                    </span>
                    <span className="xp-dates">{shortDate(lagosDate(a.firstUtc))} to {shortDate(lagosDate(a.latestUtc))}, {plural(r.counts.totalRecords, 'record')}</span>
                  </li>
                );
              })}
            </ul>
            <details className="as-table">
              <summary>Show as table</summary>
              <div className="table-scroll"><table>
                <caption className="sr">First and latest activity of the ten repositories with the most records</caption>
                <thead><tr><th scope="col">Repository</th><th scope="col">First activity</th><th scope="col">Latest activity</th><th scope="col" className="num">Records</th></tr></thead>
                <tbody>{top.map(r => (
                  <tr key={r.id}><th scope="row"><RepoName name={r} /></th><td>{shortDate(lagosDate(r.activityRange!.firstUtc))}</td>
                    <td>{shortDate(lagosDate(r.activityRange!.latestUtc))}</td><td className="num">{n(r.counts.totalRecords)}</td></tr>
                ))}</tbody>
              </table></div>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
