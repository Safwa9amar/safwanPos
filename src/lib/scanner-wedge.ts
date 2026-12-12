// A barcode scanner is a very fast keyboard: it "types" the digits and presses Enter. This tells a scan
// from a person typing, so a screen can react to a scan made anywhere on it (no field has to be focused).
// Pure, so it is unit-tested; `useScannerWedge` (hooks/use-scanner-wedge.ts) feeds it key presses.

export const WEDGE_MIN = 6;
export const WEDGE_MAX = 14;
/** A scanner sends its keys a few milliseconds apart; a person is far slower. */
export const WEDGE_MAX_GAP_MS = 80;

export interface WedgeState {
  buffer: string;
  lastAt: number;
}
export const WEDGE_IDLE: WedgeState = { buffer: "", lastAt: 0 };

/** The digit a key press stands for, whatever the keyboard layout (an Arabic layout still sends `Digit5`). */
export function wedgeDigit(key: string, code: string): string | null {
  if (/^[0-9]$/.test(key)) return key;
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  return m ? m[1] : null;
}

/**
 * One key press. Returns the next state and, when Enter closes a burst of 6 to 14 digits, the scanned code.
 * A slow digit starts a new burst; any other key drops what was collected.
 */
export function wedgeStep(state: WedgeState, e: { key: string; code: string; at: number }): { state: WedgeState; scan: string | null } {
  const fast = state.buffer === "" || e.at - state.lastAt <= WEDGE_MAX_GAP_MS;
  if (e.key === "Enter") {
    const ok = fast && state.buffer.length >= WEDGE_MIN && state.buffer.length <= WEDGE_MAX;
    return { state: WEDGE_IDLE, scan: ok ? state.buffer : null };
  }
  const digit = wedgeDigit(e.key, e.code);
  if (digit === null) return { state: WEDGE_IDLE, scan: null };
  const buffer = fast ? state.buffer + digit : digit;
  return { state: buffer.length > WEDGE_MAX ? WEDGE_IDLE : { buffer, lastAt: e.at }, scan: null };
}

/** A scanner-like burst: one word of 6+ characters typed within a wedge gap of the last key. Tab/Enter after it end a scan, not a basket item. */
export function looksLikeScan(text: string, msSinceLastKey: number): boolean {
  return text.length >= WEDGE_MIN && !/\s/.test(text) && msSinceLastKey <= WEDGE_MAX_GAP_MS;
}
