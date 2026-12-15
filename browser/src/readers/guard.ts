// Loopfolio A04: the session and generation guard around any source.
// It copies and freezes what it sends, validates every reply, shares identical reads, drops failures so a retry works,
// and ignores any reply that does not belong to the current account, generation and request.
import { ReadError, isObject, problemCodes, sameContext, validInput, validResult } from '../contracts/index.ts';
import type { Context, Operation, Operations, Problem, Reader, ReadOptions, Request, Source } from '../contracts/index.ts';

type Entry = {
  promise: Promise<unknown>;
  controller: AbortController;
  waiters: number;
  done: boolean;
  /** Stop the source and settle this read now, even when the source ignores the abort. */
  abandon: (error: ReadError) => void;
};

export interface GuardedReader extends Reader {
  /** A new account, session or generation abandons pending reads and clears every cached result. */
  setContext(next: Context): void;
}

/** Keep only the documented problem fields. Never pass a raw exception through. */
function cleanProblem(value: unknown): Problem {
  if (!isObject(value) || !problemCodes.includes(value.code as never)) throw new ReadError({ code: 'invalid' });
  const problem: Problem = { code: value.code as Problem['code'] };
  // Values are limited too: a time the app can parse, and a short label. A long string could carry a path or a stack trace.
  if (typeof value.retryAt === 'string' && !Number.isNaN(Date.parse(value.retryAt))) problem.retryAt = value.retryAt;
  if (typeof value.source === 'string' && value.source.length <= 64) problem.source = value.source;
  return problem;
}

export function createReader(source: Source, initial: Context): GuardedReader {
  // The guard keeps its own frozen copies. A caller or a source cannot change what the guard expects.
  let context: Context = Object.freeze({ ...initial });
  let token = 0;
  let counter = 0;
  const cache = new Map<string, Entry>();

  async function fetchOnce(id: string, own: Context, myToken: number, operation: Operation, input: object, entry: Entry): Promise<unknown> {
    const abandoned = new Promise<never>((_, reject) => {
      // Reject first, then abort: the source's own abort handler must not win the race below.
      entry.abandon = error => { reject(error); entry.controller.abort(); };
    });
    abandoned.catch(() => {}); // The race below reads it. This stops an unhandled rejection when the source throws first.
    // Let the caller store this entry first. A source that starts a read at once then joins it.
    await Promise.resolve();
    if (entry.controller.signal.aborted) await abandoned; // Abandoned before it started: never call the source.
    let reply: unknown;
    try {
      reply = await Promise.race([source(Object.freeze({ v: 1, id, context: own, operation, input }) as Request, entry.controller.signal), abandoned]);
    } catch (error) {
      if (myToken !== token) throw new ReadError({ code: 'expired' });
      if (error instanceof ReadError) throw new ReadError(cleanProblem(error.problem));
      throw new ReadError({ code: 'unavailable' });
    }
    // Copy the whole reply once. Every check below reads this copy, so a getter or an inherited field cannot differ between check and use.
    try {
      reply = structuredClone(reply);
    } catch {
      throw new ReadError({ code: 'invalid' });
    }
    if (!isObject(reply) || reply.v !== 1 || typeof reply.id !== 'string' || !isObject(reply.context)) throw new ReadError({ code: 'invalid' });
    // A reply for another request, account, session or generation is stale. Never assign it.
    if (reply.id !== id || !sameContext(reply.context as Context, own)) throw new ReadError({ code: 'expired' });
    if (Object.hasOwn(reply, 'problem')) throw new ReadError(cleanProblem(reply.problem));
    if (!Object.hasOwn(reply, 'result') || !validResult(operation, reply.result)) throw new ReadError({ code: 'invalid' });
    return reply.result; // Already a private copy: the source cannot change it later.
  }

  return {
    setContext(next) {
      const copy: Context = Object.freeze({ ...next }); // Copy before changing anything, so a bad argument leaves the reader as it was.
      if (sameContext(copy, context)) return;
      const pending = [...cache.values()].filter(entry => !entry.done);
      cache.clear();
      context = copy;
      token++;
      for (const entry of pending) entry.abandon(new ReadError({ code: 'expired' }));
    },

    async read<K extends Operation>(operation: K, input: Operations[K]['input'], options: ReadOptions = {}): Promise<Operations[K]['result']> {
      const signal = options.signal;
      if (signal?.aborted) throw new ReadError({ code: 'cancelled' });
      // Copy first: one read of every own string key, so a getter cannot show the guard one value and the source another.
      const safe = isObject(input) && !Array.isArray(input) ? Object.freeze(Object.fromEntries(Object.entries(input))) : input;
      if (!validInput(operation, safe)) throw new ReadError({ code: 'invalid' });
      const key = JSON.stringify([context, operation, Object.entries(safe).sort(([a], [b]) => a < b ? -1 : 1)]);
      const readToken = token;
      let entry = cache.get(key);
      if (!entry) {
        const made: Entry = { promise: Promise.resolve(), controller: new AbortController(), waiters: 0, done: false, abandon: () => {} };
        cache.set(key, made);
        made.promise = fetchOnce(`read-${++counter}`, context, token, operation, safe, made);
        made.promise.then(() => { made.done = true; }, () => {
          // Drop a failed read so the next call asks the source again.
          made.done = true;
          if (cache.get(key) === made) cache.delete(key);
        });
        entry = made;
      }
      const shared = entry;
      shared.waiters++;
      let onAbort = () => {};
      const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => {
          // The source stops only when nobody is left waiting for this read.
          if (!shared.done && --shared.waiters === 0) {
            if (cache.get(key) === shared) cache.delete(key);
            shared.abandon(new ReadError({ code: 'cancelled' }));
          }
          reject(new ReadError({ code: 'cancelled' }));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      try {
        const value = await Promise.race([shared.promise, cancelled]);
        if (readToken !== token) throw new ReadError({ code: 'expired' });
        if (signal?.aborted) throw new ReadError({ code: 'cancelled' });
        // Each caller gets its own copy, so one caller cannot change what another sees.
        return structuredClone(value) as Operations[K]['result'];
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    }
  };
}
