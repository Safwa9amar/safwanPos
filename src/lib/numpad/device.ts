import type { PadMode } from "./mode";

/** Android phones and tablets, iPhone, iPod, iPad (also iPadOS, which reports itself as a Mac with a touch screen). */
export function isMobileOs(userAgent: string, maxTouchPoints: number, platform = ""): boolean {
  if (/Android|iPhone|iPod|iPad/i.test(userAgent)) return true;
  return (/Macintosh|MacIntel/i.test(userAgent) || platform === "MacIntel") && maxTouchPoints > 1;
}

export type PadPointer = "touch" | "pen" | "mouse" | "keyboard";

/**
 * Whether the pad opens for a field that just got the focus.
 *
 * A browser cannot tell that no keyboard is plugged in, so "auto" looks at how the field was reached: a finger
 * or a pen on a touch till, not a mouse click or Tab. Phones and tablets never get the pad: they have their own keyboard.
 */
export function shouldOpenPad(o: { mode: PadMode; mobileOs: boolean; pointerType: PadPointer | string | null }): boolean {
  if (o.mobileOs || o.mode === "off") return false;
  if (o.mode === "always") return true;
  return o.pointerType === "touch" || o.pointerType === "pen";
}
