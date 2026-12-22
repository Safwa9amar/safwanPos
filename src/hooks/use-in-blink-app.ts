"use client";

import { useSyncExternalStore } from "react";

import { POS_EMBED_COOKIE } from "@/lib/blink/cookies";

const subscribe = () => () => {};
const read = () => document.cookie.split("; ").some((c) => c.startsWith(`${POS_EMBED_COOKIE}=`));

/**
 * True when the POS is the "Blink POS" screen inside the Blink mobile app (set by `/auth/handoff`, which only the
 * app opens). Hides what makes no sense there, like the "Get the Blink app" badges. False on the server.
 */
export function useInBlinkApp(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
