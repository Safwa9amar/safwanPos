"use client";

import { useSyncExternalStore } from "react";

import { isMobileOs } from "@/lib/numpad";

const noSubscribe = () => () => {};
const read = () => isMobileOs(navigator.userAgent, navigator.maxTouchPoints ?? 0, navigator.platform ?? "");

/** `null` on the server and the first client render (so they agree), then true on Android / iOS / iPadOS. */
export function useMobileOs(): boolean | null {
  return useSyncExternalStore<boolean | null>(noSubscribe, read, () => null);
}
