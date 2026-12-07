// Per-device choice for the on-screen number pad (Settings > Till). Kept in localStorage: it describes the
// screen of this PC, not the store, so it is not part of the server settings.

export type PadMode = "auto" | "always" | "off";

export const PAD_MODE_KEY = "blink-pos:numpad";
export const PAD_MODES: readonly PadMode[] = ["auto", "always", "off"];

const listeners = new Set<() => void>();
let inMemory: PadMode | null = null;

export function readPadMode(): PadMode {
  if (typeof window === "undefined") return "auto";
  try {
    const v = window.localStorage.getItem(PAD_MODE_KEY);
    return v === "always" || v === "off" || v === "auto" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writePadMode(mode: PadMode): void {
  try {
    window.localStorage.setItem(PAD_MODE_KEY, mode);
  } catch {
    /* storage blocked: the choice lasts until the page is closed */
  }
  inMemory = mode;
  listeners.forEach((l) => l());
}

/** The current mode, also right after a write that could not be stored. */
export function currentPadMode(): PadMode {
  if (typeof window === "undefined") return "auto";
  try {
    if (window.localStorage.getItem(PAD_MODE_KEY) !== null) return readPadMode();
  } catch {
    /* fall through */
  }
  return inMemory ?? "auto";
}

/** Calls `fn` when the mode changes here or in another tab. Returns the unsubscribe. */
export function subscribePadMode(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PAD_MODE_KEY || e.key === null) fn();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}
