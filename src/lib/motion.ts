/**
 * The per-device "Animations" preference. Stored in localStorage and mirrored on <html data-motion="on|off">,
 * which the stylesheet reads to zero every animation and transition. JS-driven motion (the animated numbers)
 * asks `motionEnabledNow()`, which also honours the OS "reduce motion" setting.
 */
export const MOTION_KEY = "blink-pos:motion";
const EVENT = "blink-pos:motion-change";

/** Inline script run before first paint (layout.tsx) so an "off" device never plays a first-load animation. */
export const MOTION_BOOT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(MOTION_KEY)})==="off")document.documentElement.setAttribute("data-motion","off")}catch(e){}`;

export function readMotionPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(MOTION_KEY) !== "off";
  } catch {
    return true;
  }
}

export function applyMotionPref(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-motion", on ? "on" : "off");
}

export function setMotionPref(on: boolean): void {
  try {
    window.localStorage.setItem(MOTION_KEY, on ? "on" : "off");
  } catch {
    /* storage blocked: the switch still works for this session */
  }
  applyMotionPref(on);
  window.dispatchEvent(new Event(EVENT));
}

function prefersReduced(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True when animations may play: the switch is on and the OS does not ask for reduced motion. */
export function motionEnabledNow(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-motion") !== "off" && !prefersReduced();
}

export function subscribeMotion(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  mq?.addEventListener("change", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
    mq?.removeEventListener("change", cb);
  };
}
