/**
 * Sends `items` in one request; when the server answers HTTP 400 (it rejected the whole batch as unreadable)
 * the batch is cut in halves until the offending item(s) are alone. An item that gets a 400 on its own is
 * returned in `poisoned` (the caller refuses it for good) instead of being retried forever; everything
 * else is sent normally, in order.
 *
 * If a multi-item batch ends with EVERY item poisoned, the fault is most likely in the request itself
 * (not in the items): the original error is thrown and nothing is quarantined.
 */
export async function sendBisecting<T, R extends { status: string }>(
  items: T[],
  send: (items: T[]) => Promise<R[]>,
  isBadRequest: (e: unknown) => boolean
): Promise<{ results: R[]; poisoned: T[] }> {
  let firstError: unknown;
  const run = async (part: T[]): Promise<{ results: R[]; poisoned: T[] }> => {
    try {
      return { results: await send(part), poisoned: [] };
    } catch (e) {
      if (!isBadRequest(e)) throw e;
      firstError ??= e;
      if (part.length === 1) return { results: [], poisoned: part };
      const mid = Math.ceil(part.length / 2);
      const left = await run(part.slice(0, mid));
      // An answer of "retry" means everything after it must wait for the next round.
      if (left.results.some((r) => r.status === "retry")) return left;
      const right = await run(part.slice(mid));
      return { results: [...left.results, ...right.results], poisoned: [...left.poisoned, ...right.poisoned] };
    }
  };
  const out = await run(items);
  if (items.length > 1 && out.poisoned.length === items.length) throw firstError;
  return out;
}
