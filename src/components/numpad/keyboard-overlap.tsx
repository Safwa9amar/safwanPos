"use client";

import { useEffect } from "react";

import { useMobileOs } from "./use-device";

const isEditable = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

/**
 * Phones and tablets only. The on-screen keyboard covers the page on iOS and on Android Chrome in its default mode, so:
 * - `--vvh` (visible height), `--vvt` (visible top) and `--vvb` (the gap the keyboard leaves at the bottom) are set on <html>;
 * - `data-kb-open` is set while the keyboard is up, so dialogs and sheets can sit above it (see ui/dialog.tsx, ui/sheet.tsx);
 * - the field being typed in is scrolled to the middle of what is still visible.
 */
export function KeyboardOverlap() {
  const mobileOs = useMobileOs();

  useEffect(() => {
    const vv = window.visualViewport;
    if (mobileOs !== true || !vv) return;
    const root = document.documentElement;
    let baseline = Math.max(window.innerHeight, vv.height);
    let timer = 0;

    const sync = () => {
      const focused = isEditable(document.activeElement);
      if (!focused) baseline = Math.max(window.innerHeight, vv.height);
      const open = focused && vv.height < baseline * 0.85;
      root.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
      root.style.setProperty("--vvt", `${Math.round(vv.offsetTop)}px`);
      root.style.setProperty("--vvb", `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`);
      if (open) root.setAttribute("data-kb-open", "");
      else root.removeAttribute("data-kb-open");
      return open;
    };
    const reveal = () => {
      const el = document.activeElement;
      if (!isEditable(el)) return;
      requestAnimationFrame(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
      });
    };
    const onViewport = () => {
      if (sync()) reveal();
    };
    const onFocusIn = () => {
      sync();
      reveal();
    };
    const onFocusOut = () => window.setTimeout(sync, 50);
    const onOrientation = () => {
      baseline = 0;
      window.setTimeout(sync, 300);
    };

    sync();
    vv.addEventListener("resize", onViewport);
    vv.addEventListener("scroll", onViewport);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("orientationchange", onOrientation);
    return () => {
      window.clearTimeout(timer);
      vv.removeEventListener("resize", onViewport);
      vv.removeEventListener("scroll", onViewport);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("orientationchange", onOrientation);
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvt");
      root.style.removeProperty("--vvb");
      root.removeAttribute("data-kb-open");
    };
  }, [mobileOs]);

  return null;
}
