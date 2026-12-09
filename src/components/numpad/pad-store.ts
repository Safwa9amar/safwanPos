"use client";

import { trackFeature } from "@/lib/usage";
import { useSyncExternalStore } from "react";

/** What the rest of the app may know about the pad: is it open, and is it drawn inside a screen's own slot. */
export interface PadSnapshot {
  open: boolean;
  /** Drawn in the `data-numpad-slot` of the field's `data-numpad-host` (not floating). */
  inSlot: boolean;
}

const CLOSED: PadSnapshot = { open: false, inSlot: false };
let snapshot: PadSnapshot = CLOSED;
const listeners = new Set<() => void>();

export function setPadSnapshot(next: PadSnapshot): void {
  if (next.open === snapshot.open && next.inSlot === snapshot.inSlot) return;
  if (next.open && !snapshot.open) trackFeature("numpad.use");
  snapshot = next.open ? next : CLOSED;
  listeners.forEach((l) => l());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function useNumpadSnapshot(): PadSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => CLOSED);
}

/** Set by the mounted pad; lets a button (the dialog's keyboard toggle) open the pad on a field whatever the mode. */
export const numpadController: { open: (field: HTMLInputElement) => void; close: () => void } = {
  open: () => {},
  close: () => {},
};
