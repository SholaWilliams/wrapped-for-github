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
  try {
    if (!isObject(value)) throw new Error('not an object');
    const { code, retryAt, source } = value; // One read of each field, so a getter cannot answer twice.
    if (!problemCodes.includes(code as never)) throw new Error('unknown code');
    const problem: Problem = { code: code as Problem['code'] };
    // Values are limited too: a time the app can parse, and a short label. A long string could carry a path or a stack trace.
    if (typeof retryAt === 'string' && !Number.isNaN(Date.parse(retryAt))) problem.retryAt = retryAt;
    if (typeof source === 'string' && source.length <= 64) problem.source = source;
    return problem;
  } catch {
    return { code: 'invalid' };
  }
}

export function createReader(source: Source, initial: Context): GuardedReader {
  // The guard keeps its own frozen copies. A caller or a source cannot change what the guard expects.
  let context: Context = Object.freeze({ ...initial });
  let token = 0;
  let counter = 0;
  const prefix = globalThis.crypto.randomUUID(); // Two readers never issue the same request id.
  const cache = new Map<string, Entry>();

  async function fetchOnce(id: string, own: Context, myToken: number, operation: Operation, input: Record<string, unknown>, entry: Entry): Promise<unknown> {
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
      if (error instanceof ReadError) {
        let raw: unknown;
        try { raw = error.problem; } catch { /* a hostile getter: cleanProblem reports invalid */ }
        throw new ReadError(cleanProblem(raw));
      }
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
    if (!Object.hasOwn(reply, 'result') || !validResult(operation, input, reply.result)) throw new ReadError({ code: 'invalid' });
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
      // Capture the identity first. Nothing the caller controls, such as a getter, can change which context this read belongs to.
      const own = context;
      const readToken = token;
      const signal = options.signal;
      // Copy next: one read of every own string key, so a getter cannot show the guard one value and the source another.
      let safe: unknown;
      try {
        safe = isObject(input) && !Array.isArray(input) ? Object.freeze(Object.fromEntries(Object.entries(input))) : input;
      } catch {
        throw new ReadError({ code: 'invalid' });
      }
      if (!validInput(operation, safe)) throw new ReadError({ code: 'invalid' });
      if (signal?.aborted) throw new ReadError({ code: 'cancelled' }); // A getter may have aborted the caller.
      if (readToken !== token) throw new ReadError({ code: 'expired' }); // Or moved the reader to another context and back.
      const key = JSON.stringify([own, operation, Object.entries(safe as object).sort(([a], [b]) => a < b ? -1 : 1)]);
      let entry = cache.get(key);
      if (!entry) {
        const made: Entry = { promise: Promise.resolve(), controller: new AbortController(), waiters: 0, done: false, abandon: () => {} };
        cache.set(key, made);
        made.promise = fetchOnce(`${prefix}-${++counter}`, own, readToken, operation, safe as Record<string, unknown>, made);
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
        let value: unknown;
        try {
          value = await Promise.race([shared.promise, cancelled]);
        } catch (error) {
          // A failure that arrives after the context changed is stale news: report expired, not the old problem.
          if (readToken !== token) throw new ReadError({ code: 'expired' });
          throw error;
        }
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
