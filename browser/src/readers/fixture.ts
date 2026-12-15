// Loopfolio A04: a source that answers from plain data held in memory. It makes no network request.
import type { CalendarCell, Context, Operations, Reply, Request, Snapshot, Source } from '../contracts/index.ts';
import type { DailyAnalytics, PeriodAnalytics } from '../../../src/analytics/types.ts';

export type FixtureData = {
  /** The identity this data belongs to. A reader on another account or generation rejects the reply. */
  context: Context;
  snapshot: Snapshot;
  years: number[];
  year: Record<number, PeriodAnalytics>;
  /** Key: YYYY-MM. */
  month: Record<string, PeriodAnalytics>;
  /** Key: YYYY-MM-DD. */
  day: Record<string, DailyAnalytics>;
  calendar: Record<number, CalendarCell[]>;
};

function lookup(data: FixtureData, { operation, input }: Request): unknown {
  switch (operation) {
    case 'snapshot': return data.snapshot;
    case 'years': return data.years;
    case 'year': return data.year[(input as Operations['year']['input']).year];
    case 'month': {
      const { year, month } = input as Operations['month']['input'];
      return data.month[`${year}-${String(month).padStart(2, '0')}`];
    }
    case 'day': return data.day[(input as Operations['day']['input']).date];
    case 'calendar': return data.calendar[(input as Operations['calendar']['input']).year];
  }
}

export function createFixtureSource(source: FixtureData): Source {
  // Keep a private copy: changing the original afterwards cannot relabel or change what this source serves.
  const data = structuredClone(source);
  return async (request, signal) => {
    signal.throwIfAborted();
    const found = lookup(data, request);
    const base = { v: 1 as const, id: request.id, context: structuredClone(data.context) };
    if (found === undefined) return { ...base, problem: { code: 'unavailable', source: 'fixture' } } as Reply;
    // structuredClone mimics a message across a worker boundary: a caller cannot change the fixture.
    return { ...base, result: structuredClone(found) } as Reply;
  };
}
