/**
 * Wait for the browser to be idle (or `timeoutMs`), so background work (shell warming, snapshot warm-up, prefetch) never
 * delays what the cashier is doing. Resolves at once when `signal` is already aborted; an abort also ends the wait early.
 */
export function whenIdle(timeoutMs = 5_000, signal?: { aborted: boolean }): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const ric = typeof window !== "undefined" ? (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback : undefined;
    if (ric) ric(() => resolve(), { timeout: timeoutMs });
    else setTimeout(resolve, Math.min(1_500, timeoutMs));
  });
}
