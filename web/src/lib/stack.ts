import type { CodeComposition, FrameworkExposure, LanguageLines } from './api.ts';

// Fixed language identity colours (validated palette, design direction §4.5). Others and "Other" use muted grey.
const COLOURS: Record<string, string> = {
  'C#': '#257de0', TypeScript: '#00b894', JavaScript: '#f2a600', Dart: '#f47230', Python: '#ee7fac', PowerShell: '#008a17'
};
export const OTHER = '#6b6b6b';
export const languageColour = (language: string) => COLOURS[language] ?? OTHER;

export type Share = { language: string; added: number; deleted: number; changed: number; share: number };

export const programmingLines = (c: CodeComposition) => c.languages.filter(l => l.type === 'programming');
export const programmingTotal = (c: CodeComposition) => programmingLines(c).reduce((s, l) => s + l.changed, 0);

/** Top N rows plus "Other", with shares over the rows given. */
export function topShares(rows: LanguageLines[], top: number): Share[] {
  const total = rows.reduce((s, l) => s + l.changed, 0);
  if (!total) return [];
  const shares = rows.slice(0, top).map(l => ({ language: l.language, added: l.added, deleted: l.deleted, changed: l.changed, share: l.changed / total }));
  const rest = rows.slice(top);
  const sum = (key: 'added' | 'deleted' | 'changed') => rest.reduce((t, l) => t + l[key], 0);
  if (rest.length && sum('changed')) shares.push({ language: 'Other', added: sum('added'), deleted: sum('deleted'), changed: sum('changed'), share: sum('changed') / total });
  return shares;
}

/** Top N programming languages plus "Other". Shares are over programming lines only. */
export const programmingShares = (c: CodeComposition, top = 5) => topShares(programmingLines(c), top);

export const CATEGORY_WORD: Record<FrameworkExposure['category'], string> = {
  web: 'Web', ui: 'Interface', mobile: 'Mobile', desktop: 'Desktop', data: 'Data', platform: 'Platform', tooling: 'Tooling', test: 'Testing'
};
const MAIN = new Set<FrameworkExposure['category']>(['web', 'ui', 'mobile', 'desktop', 'data']);
export const mainFrameworks = (c: CodeComposition) => c.frameworks.filter(f => MAIN.has(f.category));
export const supportingFrameworks = (c: CodeComposition) => c.frameworks.filter(f => !MAIN.has(f.category));

export const EXCLUSION_WORD = {
  lockfile: 'Lock files', vendored: 'Vendored libraries', build_output: 'Build output', generated: 'Generated files',
  data: 'Data files', bulk_import: 'Bulk imports', large_added_file: 'Large pasted files'
} as const;

export const percent = (share: number) => share > 0 && share < 0.001 ? '<0.1%' : `${share >= 0.095 || share === 0 ? Math.round(share * 100) : (share * 100).toFixed(1)}%`;
