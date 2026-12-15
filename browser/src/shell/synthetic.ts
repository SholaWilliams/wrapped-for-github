// Loopfolio B01: synthetic content that exercises the shell. It is not anyone's data and not the sample story.
// Real chapters come from the story compiler (G tasks); the fictional sample year is B03.

export type Chapter = { id: string; title: string; fact: string; start: string };
export const chapters: readonly Chapter[] = [
  { id: 'rhythm', title: 'Rhythm', fact: 'A week with a steady beat.', start: '2025-01-06' },
  { id: 'peak', title: 'Peak', fact: 'One busy square in a quiet week.', start: '2025-02-03' },
  { id: 'quiet', title: 'Quiet', fact: 'A week with verified zeros.', start: '2025-03-03' }
];

const DAY = 86_400_000;
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Four weeks of seven days from the chapter's start date. */
export function daysOf(chapter: Chapter) {
  const first = Date.parse(chapter.start);
  return Array.from({ length: 28 }, (_, index) => {
    const date = isoDate(first + index * DAY);
    // A fixed, made-up pattern. The quiet chapter has verified zeros and no local records.
    const native = chapter.id === 'quiet' ? 0 : (index * 7 + chapter.id.length) % 9;
    const records = chapter.id === 'quiet' ? 0 : native === 0 ? 0 : Math.max(1, native - 1);
    return { date, native, records };
  });
}

export const longDate = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
