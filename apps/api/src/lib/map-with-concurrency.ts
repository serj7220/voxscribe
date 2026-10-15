/**
 * `Promise.all(items.map(fn))` with at most `limit` calls in flight. Results keep the order of
 * `items`, whatever order the calls finish in.
 *
 * Fails fast: the first error aborts the signal passed to the calls still running (so paid LLM
 * requests are cancelled), no new calls start, and that first error is rethrown once every
 * running call has settled — nothing is left running in the background. Aborting `signal` stops
 * the same way.
 *
 * A tiny own helper instead of `p-limit`: one function with abort support isn't worth a dependency.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number, signal: AbortSignal) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`limit must be a positive integer, got ${limit}`);
  }

  const failFast = new AbortController();
  const combined = signal ? AbortSignal.any([signal, failFast.signal]) : failFast.signal;
  const results = new Array<R>(items.length);
  let failure: { error: unknown } | undefined;
  let next = 0;

  // Each worker takes the next item until none are left; `limit` workers run side by side.
  const worker = async () => {
    while (next < items.length) {
      combined.throwIfAborted();
      const index = next++;
      try {
        results[index] = await fn(items[index] as T, index, combined);
      } catch (error) {
        failure ??= { error };
        failFast.abort();
        throw error;
      }
    }
  };

  const settled = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  if (failure) {
    throw failure.error;
  }
  // Only reachable when `signal` was aborted before a call started: rethrow its reason.
  const rejected = settled.find((result) => result.status === 'rejected');
  if (rejected) {
    throw rejected.reason;
  }
  return results;
}
