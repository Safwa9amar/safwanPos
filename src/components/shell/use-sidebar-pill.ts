"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The sidebar is rebuilt on every navigation (each page renders its own layout), so a highlight that "slides" has to
 * remember where it was. Module memory, like `remembered` in app-sidebar: the pill's last box inside the scroll content.
 * On mount the pill is dropped at that old box without a transition and then moved to the current page's link, so the
 * highlight glides from the previous item to the new one across the navigation. Links are not touched (no remount, the
 * remembered scroll position is applied by the caller before this runs).
 */
const last: { box: { x: number; y: number; w: number; h: number } | null } = { box: null };

type Box = { x: number; y: number; w: number; h: number };

function activeBox(scroller: HTMLElement): Box | null {
  const el = scroller.querySelector<HTMLElement>('[aria-current="page"]');
  if (!el) return null;
  const a = el.getBoundingClientRect();
  const s = scroller.getBoundingClientRect();
  if (a.width === 0 || a.height === 0) return null;
  return { x: a.left - s.left + scroller.scrollLeft, y: a.top - s.top + scroller.scrollTop, w: a.width, h: a.height };
}

function place(pill: HTMLElement, box: Box | null, animate: boolean): void {
  if (!box) {
    pill.style.opacity = "0";
    return;
  }
  if (!animate) pill.style.transition = "none";
  pill.style.opacity = "1";
  pill.style.width = `${box.w}px`;
  pill.style.height = `${box.h}px`;
  pill.style.transform = `translate(${box.x}px, ${box.y}px)`;
  if (!animate) {
    void pill.offsetWidth;
    pill.style.transition = "";
  }
}

/** The effect body, kept out of the hook (it works on DOM nodes and module memory, nothing React tracks). Returns the cleanup. */
function runSidebarPill(sc: HTMLElement, p: HTMLElement, enabled: boolean): (() => void) | void {
  if (!enabled) {
    delete sc.dataset.pill;
    return;
  }
  const next = activeBox(sc);
  if (next && last.box) {
    // Start where the highlight was on the previous page, then glide to the new link.
    place(p, last.box, false);
    void p.offsetWidth;
    place(p, next, true);
  } else {
    place(p, next, false);
  }
  if (next) {
    sc.dataset.pill = "on";
    last.box = next;
  } else {
    delete sc.dataset.pill;
  }
  // Follow links that move while an area opens / closes (collapsible animation), then settle.
  let raf = 0;
  let running = 0;
  let startedAt = 0;
  const settle = () => {
    running = 0;
    cancelAnimationFrame(raf);
    const b = activeBox(sc);
    place(p, b, true);
    if (b) last.box = b;
  };
  const follow = (now: number) => {
    // Safety net: an animation that never reports its end must not keep this loop alive.
    if (now - startedAt > 600) return settle();
    const b = activeBox(sc);
    place(p, b, false);
    if (b) last.box = b;
    raf = requestAnimationFrame(follow);
  };
  const start = () => {
    running += 1;
    if (running === 1) {
      startedAt = performance.now();
      raf = requestAnimationFrame(follow);
    }
  };
  const stop = () => {
    running = Math.max(0, running - 1);
    if (running === 0) settle();
  };
  sc.addEventListener("animationstart", start);
  sc.addEventListener("animationend", stop);
  sc.addEventListener("animationcancel", stop);
  const onResize = () => place(p, activeBox(sc), false);
  window.addEventListener("resize", onResize);
  return () => {
    cancelAnimationFrame(raf);
    sc.removeEventListener("animationstart", start);
    sc.removeEventListener("animationend", stop);
    sc.removeEventListener("animationcancel", stop);
    window.removeEventListener("resize", onResize);
  };
}

/** Drives `pill` under the current page's link inside `scroller`. `deps` are the things that move or change the links. */
export function useSidebarPill(scroller: RefObject<HTMLElement | null>, pill: RefObject<HTMLElement | null>, enabled: boolean, deps: unknown[]): void {
  useIsoLayoutEffect(() => {
    const sc = scroller.current;
    const p = pill.current;
    if (!sc || !p) return;
    return runSidebarPill(sc, p, enabled);
  }, [enabled, ...deps]);
}
