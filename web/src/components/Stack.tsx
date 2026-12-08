import { Suspense, use } from 'react';
import type { CSSProperties } from 'react';
import { repositoryNames } from '../lib/api.ts';
import type { FrameworkExposure, StackUpgrade } from '../lib/api.ts';
import { n, plural } from '../lib/format.ts';
import { CATEGORY_WORD, languageColour, percent } from '../lib/stack.ts';
import type { Share } from '../lib/stack.ts';

/** A 100% bar of language shares. Direct labels under segments of 8% or more; the legend names every segment. */
export function LanguageBar({ shares, compact = false, table = true, caption = 'Programming languages by lines changed' }: {
  shares: Share[]; compact?: boolean; table?: boolean; caption?: string;
}) {
  if (!shares.length) return null;
  const summary = shares.map(s => `${s.language} ${percent(s.share)}`).join(', ');
  return (
    <figure className={`lang${compact ? ' lang--compact' : ''}`}>
      <div className="lang-bar" role="img" aria-label={`${caption}: ${summary}`}>
        {shares.map(s => <i key={s.language} style={{ '--s': s.share, background: languageColour(s.language) } as CSSProperties} />)}
      </div>
      {!compact && (
        <>
          <div className="lang-labels" aria-hidden="true">
            {shares.map(s => <span key={s.language} style={{ '--s': s.share } as CSSProperties}>{s.share >= 0.08 ? s.language : ''}</span>)}
          </div>
          <ul className="lang-legend">
            {shares.map(s => (
              <li key={s.language}><i style={{ background: languageColour(s.language) }} />{s.language} <span className="num">{percent(s.share)}</span></li>
            ))}
          </ul>
          {table && (
            <details className="as-table">
              <summary>Show as table</summary>
              <table>
                <caption className="sr">{caption}</caption>
                <thead><tr><th scope="col">Language</th><th scope="col" className="num">Added</th><th scope="col" className="num">Deleted</th>
                  <th scope="col" className="num">Changed</th><th scope="col" className="num">Share</th></tr></thead>
                <tbody>{shares.map(s => (
                  <tr key={s.language}><th scope="row">{s.language}</th><td className="num">{n(s.added)}</td><td className="num">{n(s.deleted)}</td>
                    <td className="num">{n(s.changed)}</td><td className="num">{percent(s.share)}</td></tr>
                ))}</tbody>
              </table>
            </details>
          )}
        </>
      )}
    </figure>
  );
}

export const years = (f: Pick<FrameworkExposure, 'firstYear' | 'lastYear'>) =>
  f.firstYear === f.lastYear ? `${f.firstYear}` : `${f.firstYear}–${f.lastYear}`;

/** Frameworks in one type size. Exposure is repository-level, so the words say "in repositories". */
export function FrameworkLineUp({ frameworks, showYears = true }: { frameworks: FrameworkExposure[]; showYears?: boolean }) {
  if (!frameworks.length) return null;
  return (
    <ul className="lineup">
      {frameworks.map(f => (
        <li key={f.id}>
          <span className="lineup-name">{f.name}</span>
          <span className="lineup-cat">{CATEGORY_WORD[f.category]}</span>
          <span className="lineup-count num">{plural(f.commits, 'commit')} in {plural(f.repositoryIds.length, 'repository', 'repositories')}</span>
          {showYears && <span className="lineup-years num">{years(f)}</span>}
        </li>
      ))}
    </ul>
  );
}

export const RepoName = ({ name }: { name: { fullName: string; visibility: string } | undefined }) => name
  ? <>{name.fullName}{name.visibility.toLowerCase() === 'private' && <span className="private"> Private</span>}</>
  : <>Unknown repository</>;

function Upgrades({ upgrades }: { upgrades: StackUpgrade[] }) {
  const names = use(repositoryNames(upgrades.map(u => u.repositoryId)));
  return (
    <ul className="upgrades">
      {upgrades.map((u, i) => (
        <li key={i}><RepoName name={names.get(u.repositoryId)} />: <span className="num">{u.from} → {u.to}</span> <span className="note num">{u.year}</span></li>
      ))}
    </ul>
  );
}

export const UpgradeList = ({ upgrades }: { upgrades: StackUpgrade[] }) => upgrades.length
  ? <Suspense fallback={null}><Upgrades upgrades={upgrades} /></Suspense> : null;
