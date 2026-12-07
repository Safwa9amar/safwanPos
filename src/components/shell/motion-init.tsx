"use client";

import { useEffect } from "react";
import { applyMotionPref, readMotionPref } from "@/lib/motion";

/** Puts the saved Animations switch on <html data-motion>. The inline boot script in layout.tsx does it before paint; this covers the rest. */
export function MotionInit() {
  useEffect(() => {
    applyMotionPref(readMotionPref());
  }, []);
  return null;
}
