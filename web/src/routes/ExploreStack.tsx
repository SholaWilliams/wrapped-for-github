import { Suspense, use, useState } from 'react';
import type { ReactNode } from 'react';
import { ExploreNav } from '../components/ExploreNav.tsx';
import { FrameworkLineUp, LanguageBar, RepoName, UpgradeList, years as yearSpan } from '../components/Stack.tsx';
import { api, repositoryNames } from '../lib/api.ts';
import type { CodeComposition, CoverageStatus, FrameworkExposure } from '../lib/api.ts';
import { yearStyle } from '../lib/calendar.ts';
import { n, plural } from '../lib/format.ts';
import { Link, useSearch } from '../lib/router.tsx';
import { CATEGORY_WORD, EXCLUSION_WORD, mainFrameworks, percent, programmingLines, supportingFrameworks, topShares } from '../lib/stack.ts';
import { Segmented } from './ExploreCalendar.tsx';
import NotFound from './NotFound.tsx';

const STATUS_WORD: Record<CoverageStatus, string> = { verified: 'Verified', partial: 'Partial', unavailable: 'Not verified' };

function Table({ caption, head, children, right = [] }: { caption: string; head: string[]; children: ReactNode; right?: number[] }) {
  return (
    <div className="table-scroll">
      <table className="data">
        <caption className="sr">{caption}</caption>
        <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={right.includes(i) ? 'num' : undefined}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="stack-section" aria-label={title}>
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {children}
    </section>
  );
}

function FrameworkTable({ rows, caption }: { rows: FrameworkExposure[]; caption: string }) {
  if (!rows.length) return <p className="note">None found.</p>;
  return (
    <Table caption={caption} head={['Framework', 'Category', 'Repositories', 'Commits', 'Lines changed', 'Years', 'Versions']} right={[2, 3, 4]}>
      {rows.map(f => (
        <tr key={f.id}>
          <th scope="row">{f.name}</th><td>{CATEGORY_WORD[f.category]}</td><td className="num">{n(f.repositoryIds.length)}</td>
          <td className="num">{n(f.commits)}</td><td className="num">{n(f.changed)}</td><td className="tab">{yearSpan(f)}</td>
          <td>{f.versions.slice(0, 3).join(', ') || 'None written'}</td>
        </tr>
      ))}
    </Table>
  );
}

function Repositories({ c }: { c: CodeComposition }) {
  const names = use(repositoryNames(c.repositories.map(r => r.repositoryId)));
  if (!c.repositories.length) return <p className="note">No repositories with measured commits.</p>;
  return (
    <Table caption="Repositories by commits and lines changed" head={['Repository', 'Commits', 'Lines changed', 'Top language']} right={[1, 2]}>
      {c.repositories.map(r => (
        <tr key={r.repositoryId}>
          <th scope="row"><RepoName name={names.get(r.repositoryId)} /></th><td className="num">{n(r.commits)}</td>
          <td className="num">{n(r.changed)}</td><td>{r.topLanguage ?? 'None'}</td>
        </tr>
      ))}
    </Table>
  );
}

function Languages({ c }: { c: CodeComposition }) {
  const [types, setTypes] = useState<'programming' | 'all'>('programming');
  const rows = types === 'programming' ? programmingLines(c) : c.languages;
  const total = rows.reduce((s, l) => s + l.changed, 0);
  return (
    <Section title="Languages" note="Shares are over the lines in the rows shown.">
      <Segmented legend="Show" name="types" value={types} onChange={setTypes} options={[['programming', 'Programming'], ['all', 'All types']]} />
      <LanguageBar shares={topShares(rows, 5)} table={false} caption={types === 'programming' ? 'Programming languages by lines changed' : 'All languages by lines changed'} />
      <Table caption="Languages by lines changed" head={['Language', 'Type', 'Added', 'Deleted', 'Changed', 'Share']} right={[2, 3, 4, 5]}>
        {rows.map(l => (
          <tr key={l.language}>
            <th scope="row">{l.language}</th><td>{l.type[0].toUpperCase() + l.type.slice(1)}</td><td className="num">{n(l.added)}</td>
            <td className="num">{n(l.deleted)}</td><td className="num">{n(l.changed)}</td><td className="num">{total ? percent(l.changed / total) : ''}</td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

function Stack({ c, period }: { c: CodeComposition; period: string }) {
  const main = mainFrameworks(c);
  const support = supportingFrameworks(c);
  const { commits, lines, coauthored, excluded } = c;
  const fw = c.frameworkCoverage;
  // A fresh archive has commits but no line data until the composition pass runs.
  if (commits.inScope > 0 && commits.measured + commits.partial === 0) return (
    <div className="explore-main stack-main">
      <p className="lead">No line data yet. Run <code style={{ whiteSpace: 'nowrap' }}>npm run sync -- --composition</code> to measure your commits. Reload this page when the sync finishes.</p>
    </div>
  );
  return (
    <div className="explore-main stack-main">
      <p className="coverage">
        Lines: {STATUS_WORD[c.status].toLowerCase()}.{c.status !== 'verified' && ` ${n(commits.measured + commits.partial)} of ${n(commits.inScope)} commits measured${commits.partial ? `, ${n(commits.partial)} with an incomplete per-file split` : ''}.`}
        {' '}Frameworks: {STATUS_WORD[fw.status].toLowerCase()}, {n(fw.snapshots)} of {n(fw.scoped)} repository-years read.
        {' '}From your own commits. {period === 'all' ? 'Every year' : period}.
      </p>

      <Section title="Lines" note="Lines changed in your commits. Co-authored lines are shown apart and never added in.">
        <Table caption="Lines changed in your commits" head={['Measure', 'Value']} right={[1]}>
          <tr><th scope="row">Lines changed</th><td className="num">{n(lines.changed)}</td></tr>
          <tr><th scope="row">Lines added</th><td className="num">{n(lines.added)}</td></tr>
          <tr><th scope="row">Lines deleted</th><td className="num">{n(lines.deleted)}</td></tr>
          <tr><th scope="row">Commits measured</th><td className="num">{n(commits.measured + commits.partial)} of {n(commits.inScope)}</td></tr>
          <tr><th scope="row">Co-authored commits</th><td className="num">{n(coauthored.commits)}</td></tr>
          <tr><th scope="row">Co-authored lines changed</th><td className="num">{n(coauthored.changed)}</td></tr>
        </Table>
      </Section>

      <Languages c={c} />

      <Section title="Frameworks" note="Exposure is by repository. Commits are those made in repositories that used the framework, in the years it was present.">
        <FrameworkLineUp frameworks={main.slice(0, 6)} />
        <FrameworkTable rows={main} caption="Main frameworks in the repositories you worked in" />
      </Section>

      <Section title="Libraries and tools" note="Platform, tooling and test libraries. Their commit counts are high because they sit in many repositories.">
        <FrameworkTable rows={support} caption="Libraries and tools in the repositories you worked in" />
      </Section>

      <Section title="Runtimes">
        {c.runtimes.length ? (
          <Table caption="Runtimes in the repositories you worked in" head={['Runtime', 'Repositories', 'Years']} right={[1]}>
            {c.runtimes.map(r => (
              <tr key={r.runtime}><th scope="row">{r.runtime}</th><td className="num">{n(r.repositoryIds.length)}</td><td className="tab">{yearSpan(r)}</td></tr>
            ))}
          </Table>
        ) : <p className="note">None found.</p>}
      </Section>

      <Section title="Upgrades">
        {c.upgrades.length ? <UpgradeList upgrades={c.upgrades} /> : <p className="note">No upgrades in this period.</p>}
      </Section>

      <Section title="Repositories">
        <Suspense fallback={<p className="note">Loading repository names.</p>}><Repositories c={c} /></Suspense>
      </Section>

      <Section title="Left out" note="Lines that do not count towards the figures above.">
        <Table caption="Lines and commits left out of the counts" head={['Reason', 'Lines']} right={[1]}>
          {(Object.keys(EXCLUSION_WORD) as (keyof typeof EXCLUSION_WORD)[]).map(k => (
            <tr key={k}><th scope="row">{EXCLUSION_WORD[k]}</th><td className="num">{n(excluded[k])}</td></tr>
          ))}
          <tr><th scope="row">Lines GitHub did not count per file</th><td className="num">{n(c.unattributed)}</td></tr>
          <tr><th scope="row">Bulk-import commits</th><td className="num">{plural(commits.bulkImports, 'commit')}</td></tr>
          <tr><th scope="row">Merge commits</th><td className="num">{plural(commits.merges, 'commit')}</td></tr>
        </Table>
      </Section>
    </div>
  );
}

export default function ExploreStack() {
  const years = use(api.years());
  const param = useSearch('period');
  const period = param && years.includes(Number(param)) ? param : param && param !== 'all' ? null : 'all';
  if (period === null) return <NotFound />;
  return (
    <div className="explore">
      <div className="explore-bar">
        <p className="crumbs"><Link href="/explore">Explore</Link> <span aria-hidden="true">/</span> Stack</p>
        {period !== 'all' && <Link href={`/story/${period}`} className="story-link">Read the {period} story</Link>}
      </div>
      <ExploreNav active="stack" calendarHref={`/explore/calendar/${years[years.length - 1]}`} />
      <h1 className="sr">Stack, {period === 'all' ? 'all time' : period}</h1>
      <nav className="year-rail" aria-label="Period">
        <Link href="/explore/stack" className="all" aria-current={period === 'all' ? 'page' : undefined}>All time</Link>
        {years.map(y => (
          <Link key={y} href={`/explore/stack?period=${y}`} className="num" style={yearStyle(y)}
            aria-current={String(y) === period ? 'page' : undefined}>{y}</Link>
        ))}
      </nav>
      <div className="explore-body stack-body">
        <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
          <Loaded period={period} />
        </Suspense>
      </div>
    </div>
  );
}

function Loaded({ period }: { period: string }) {
  const c = use(period === 'all' ? api.compositionAllTime() : api.compositionYear(Number(period)));
  return <Stack c={c} period={period} />;
}
