"use client";

import { useSyncExternalStore } from "react";
import { motionEnabledNow, readMotionPref, subscribeMotion } from "@/lib/motion";

/** True when JS-driven animation may play (switch on and no OS reduced-motion request). False on the server. */
export function useMotionEnabled(): boolean {
  return useSyncExternalStore(subscribeMotion, motionEnabledNow, () => false);
}

/** The Animations switch itself (ignores the OS setting), for the Settings page. Defaults to on on the server. */
export function useMotionPref(): boolean {
  return useSyncExternalStore(subscribeMotion, readMotionPref, () => true);
}
