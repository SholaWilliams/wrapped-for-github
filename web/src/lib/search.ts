import { fullDate, month } from './format.ts';

// Pure query parsing and matching for the search popover. No React, no fetch.

export type Hit = { kind: 'repository' | 'day' | 'month' | 'year' | 'framework'; label: string; detail: string; href: string };
export type SearchRepo = { id: number; fullName: string; visibility: string };

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (value: number) => String(value).padStart(2, '0');

/** "mar", "march" and "sept" all give 3. Unknown words give 0. */
function monthNumber(word: string) {
  if (word.length < 3) return 0;
  const index = MONTH_NAMES.findIndex(name => name.startsWith(word));
  return index + 1;
}

function validDay(year: number, m: number, day: number) {
  const date = new Date(Date.UTC(year, m - 1, day));
  return m >= 1 && m <= 12 && date.getUTCFullYear() === year && date.getUTCMonth() === m - 1 && date.getUTCDate() === day;
}

export type ParsedDate = { kind: 'day'; date: string } | { kind: 'month'; period: string } | { kind: 'year'; year: number };

/** Reads `2024-03-31`, `31 March 2024`, `March 31 2024`, `March 2024`, `2024-03` and `2024`. Only years in the archive count. */
export function parseDate(query: string, years: readonly number[]): ParsedDate | null {
  const q = query.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let year = 0, m = 0, day: number | null = null;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q))) [year, m, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+) (\d{4})$/.exec(q))) [year, m, day] = [Number(match[3]), monthNumber(match[2]), Number(match[1])];
  else if ((match = /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/.exec(q))) [year, m, day] = [Number(match[3]), monthNumber(match[1]), Number(match[2])];
  else if ((match = /^(\d{4})-(\d{1,2})$/.exec(q))) [year, m] = [Number(match[1]), Number(match[2])];
  else if ((match = /^([a-z]+) (\d{4})$/.exec(q))) [year, m] = [Number(match[2]), monthNumber(match[1])];
  else if ((match = /^(\d{4})$/.exec(q))) year = Number(match[1]);
  else return null;
  if (!years.includes(year)) return null;
  if (!m) return match[0].length === 4 ? { kind: 'year', year } : null;
  if (day === null) return m >= 1 && m <= 12 ? { kind: 'month', period: `${year}-${pad(m)}` } : null;
  return validDay(year, m, day) ? { kind: 'day', date: `${year}-${pad(m)}-${pad(day)}` } : null;
}

/** Lower is better. null means no match. */
function rank(text: string, query: string): number | null {
  const t = text.toLowerCase();
  const name = t.slice(t.lastIndexOf('/') + 1);
  if (t === query || name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (t.startsWith(query)) return 1.5;
  if (t.split(/[^a-z0-9]+/).some(word => word.startsWith(query))) return 2;
  if (t.includes(query)) return 3;
  const tokens = query.split(' ').filter(Boolean);
  return tokens.length > 1 && tokens.every(token => t.includes(token)) ? 4 : null;
}

export const SEARCH_LIMIT = 10;

/** Ranked results: a matching date first, then frameworks and repositories by match quality. */
export function search(query: string, years: readonly number[], repos: readonly SearchRepo[], frameworks: readonly string[]): Hit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return [];
  const hits: Hit[] = [];
  const date = parseDate(q, years);
  if (date?.kind === 'day') hits.push({ kind: 'day', label: fullDate(date.date), detail: 'Day', href: `/day/${date.date}` });
  if (date?.kind === 'month') hits.push({
    kind: 'month', label: `${month(date.period)} ${date.period.slice(0, 4)}`, detail: 'Month in the analytics explorer', href: `/explore/analytics?period=${date.period}`
  });
  if (date?.kind === 'year') hits.push({ kind: 'year', label: String(date.year), detail: 'Year story', href: `/story/${date.year}` });

  const scored: { score: number; order: number; hit: Hit }[] = [];
  [...new Set(frameworks)].forEach(name => {
    const score = rank(name, q);
    if (score !== null) scored.push({ score, order: scored.length, hit: { kind: 'framework', label: name, detail: 'Framework, in the stack explorer', href: '/explore/stack' } });
  });
  repos.forEach(repo => {
    const score = rank(repo.fullName, q);
    if (score !== null) scored.push({
      score, order: scored.length,
      hit: { kind: 'repository', label: repo.fullName, detail: repo.visibility.toLowerCase() === 'private' ? 'Private repository' : 'Repository', href: `/explore/repositories/${repo.id}` }
    });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return [...hits, ...scored.map(s => s.hit)].slice(0, SEARCH_LIMIT);
}
