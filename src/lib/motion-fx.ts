import { motionEnabledNow } from "@/lib/motion";

/** Small one-shot effects on an element (Web Animations API: transform / opacity / tint only). Each is a no-op with motion off. */
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

function play(el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions): void {
  if (!el || typeof el.animate !== "function" || !motionEnabledNow()) return;
  el.animate(keyframes, options);
}

/** A number that changed: 1 -> 1.15 -> 1. */
export function popEl(el: Element | null | undefined): void {
  play(el, [{ transform: "scale(1)" }, { transform: "scale(1.15)", offset: 0.4 }, { transform: "scale(1)" }], { duration: 200, easing: EASE_OUT });
}

/** One short bell wiggle (rotate about the top; symmetric, so identical in RTL). */
export function wiggleEl(el: Element | null | undefined): void {
  play(el, [{ rotate: "0deg" }, { rotate: "-14deg", offset: 0.2 }, { rotate: "12deg", offset: 0.4 }, { rotate: "-8deg", offset: 0.6 }, { rotate: "4deg", offset: 0.8 }, { rotate: "0deg" }], { duration: 450, easing: "ease-in-out" });
}

/** Content that swaps in place (the cart when another cart tab is picked): a quick cross-fade, no movement. */
export function fadeSwapEl(el: Element | null | undefined): void {
  play(el, [{ opacity: 0.35 }, { opacity: 1 }], { duration: 130, easing: EASE_OUT });
}

/** A ring that blooms around an element and fades (a till tile that was just added to the cart). */
export function ringEl(el: Element | null | undefined): void {
  play(el, [{ boxShadow: "0 0 0 0 hsl(var(--primary) / 0.45)" }, { boxShadow: "0 0 0 6px hsl(var(--primary) / 0)" }], { duration: 420, easing: "ease-out" });
}

/** A primary tint that fades out (a cart line that was added to). */
export function flashEl(el: Element | null | undefined): void {
  play(el, [{ backgroundColor: "hsl(var(--primary) / 0.14)" }, { backgroundColor: "hsl(var(--primary) / 0)" }], { duration: 500, easing: "ease-out" });
}

/** A short horizontal shake (scan found nothing). Symmetric, so identical in RTL. */
export function shakeEl(el: Element | null | undefined): void {
  play(
    el,
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-6px)", offset: 0.2 },
      { transform: "translateX(6px)", offset: 0.4 },
      { transform: "translateX(-4px)", offset: 0.6 },
      { transform: "translateX(3px)", offset: 0.8 },
      { transform: "translateX(0)" },
    ],
    { duration: 300, easing: "ease-in-out" }
  );
}
