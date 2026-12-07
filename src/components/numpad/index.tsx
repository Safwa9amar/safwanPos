"use client";

import { KeyboardOverlap } from "./keyboard-overlap";
import { NumberPad } from "./number-pad";

/** Everything for typing numbers, mounted once in the app shell: the on-screen pad (touch tills) and the keyboard-overlap helper (phones). */
export function NumpadRoot() {
  return (
    <>
      <NumberPad />
      <KeyboardOverlap />
    </>
  );
}

export { numpadController, useNumpadSnapshot } from "./pad-store";
export { useMobileOs } from "./use-device";
