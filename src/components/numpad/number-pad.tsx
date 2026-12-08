"use client";

import { playSound } from "@/lib/sounds";
import { Check, Delete } from "lucide-react";
import { cloneElement, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { useTranslation } from "@/hooks/use-translation";
import {
  allowsDecimals,
  applyKey,
  currentPadMode,
  isNumericField,
  PAD_MAX_LENGTH,
  shouldOpenPad,
  subscribePadMode,
  type PadKey,
  type PadMode,
} from "@/lib/numpad";
import { cn } from "@/lib/utils";
import { motionEnabledNow } from "@/lib/motion";

import { fieldLabel } from "./field-label";
import { numpadController, setPadSnapshot } from "./pad-store";
import { useMobileOs } from "./use-device";

const PAD_WIDTH = 300;
const PAD_ESTIMATE_HEIGHT = 470;
/** Below this width the floating pad docks to the bottom edge, full width. */
const DOCK_BELOW = 640;
/** A focus that follows a tap within this time counts as reached by that tap (a dialog focusing its first field after a touch). */
const POINTER_MEMORY_MS = 1500;

const ROWS: PadKey[][] = [
  ["7", "8", "9"],
  ["4", "5", "6"],
  ["1", "2", "3"],
  ["clear", "0", "back"],
  ["00", "000", "."],
];

const nativeValueSetter = () => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

/** An element the user types text into (a non-numeric field the pad should step aside for). */
function isTextEntry(el: Element): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "reset", "range", "file", "image", "color"].includes(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/** Scroll the field's nearest scrollable parent (or the page) so the field ends above `limit` (a viewport y). */
function revealAbove(field: HTMLElement, limit: number) {
  const overflow = field.getBoundingClientRect().bottom - limit;
  if (overflow <= 0) return;
  let el: HTMLElement | null = field.parentElement;
  while (el && el !== document.body) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) {
      el.scrollTop += overflow;
      return;
    }
    el = el.parentElement;
  }
  window.scrollBy({ top: overflow });
}

interface Pos {
  docked: boolean;
  top: number;
  left: number;
}

/**
 * The on-screen number pad for touch tills with no keyboard. Mounted once; it watches every field in the app and opens for the
 * ones that take a number (see `isNumericField`), writing into them with a real `input` event so React / react-hook-form see
 * the value. Never opens on Android / iOS: those have their own number keyboard.
 */
export function NumberPad() {
  const { t } = useTranslation();
  const mode = useSyncExternalStore(subscribePadMode, currentPadMode, (): PadMode => "auto");
  const mobileOs = useMobileOs();

  const [field, setField] = useState<HTMLInputElement | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [buffer, setBuffer] = useState("");
  const [label, setLabel] = useState("");
  const [decimals, setDecimals] = useState(true);
  const [pos, setPos] = useState<Pos | null>(null);

  const fieldRef = useRef<HTMLInputElement | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);
  const bufferRef = useRef("");
  const freshRef = useRef(true);
  const lastWrittenRef = useRef("");
  const writingRef = useRef(false);
  const savedAttrs = useRef<{ inputmode: string | null; policy: string | null } | null>(null);
  const modeRef = useRef(mode);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const releaseField = useCallback(() => {
    const el = fieldRef.current;
    const saved = savedAttrs.current;
    if (el && saved) {
      if (saved.inputmode === null) el.removeAttribute("inputmode");
      else el.setAttribute("inputmode", saved.inputmode);
      if (saved.policy === null) el.removeAttribute("virtualkeyboardpolicy");
      else el.setAttribute("virtualkeyboardpolicy", saved.policy);
      el.removeAttribute("data-numpad-im");
    }
    savedAttrs.current = null;
    hostRef.current?.removeAttribute("data-numpad-open");
    hostRef.current = null;
  }, []);

  const closePad = useCallback(() => {
    releaseField();
    fieldRef.current = null;
    setField(null);
    setSlot(null);
    setPos(null);
  }, [releaseField]);

  const openFor = useCallback(
    (el: HTMLInputElement) => {
      if (fieldRef.current === el) return;
      releaseField();
      fieldRef.current = el;
      const inputmode = el.getAttribute("inputmode");
      savedAttrs.current = { inputmode, policy: el.getAttribute("virtualkeyboardpolicy") };
      // The browser reads the keyboard kind from inputmode: remember ours so the field still counts as numeric.
      if (inputmode !== null) el.setAttribute("data-numpad-im", inputmode);
      setDecimals(allowsDecimals(el));
      el.setAttribute("inputmode", "none");
      el.setAttribute("virtualkeyboardpolicy", "manual");
      freshRef.current = true;
      lastWrittenRef.current = el.value;
      bufferRef.current = el.value;
      setBuffer(el.value);
      setLabel(fieldLabel(el));
      const host = el.closest<HTMLElement>("[data-numpad-host]");
      const slotEl = host?.querySelector<HTMLElement>("[data-numpad-slot]") ?? null;
      if (host && slotEl) {
        host.setAttribute("data-numpad-open", "true");
        hostRef.current = host;
      }
      setSlot(slotEl);
      setField(el);
    },
    [releaseField]
  );

  const press = useCallback(
    (key: PadKey) => {
      const el = fieldRef.current;
      if (!el) return;
      if (!el.isConnected) {
        closePad();
        return;
      }
      // The value was changed by something else (a quick-amount chip, the real keyboard): start from it, and the next digit replaces it.
      if (el.value !== lastWrittenRef.current) {
        bufferRef.current = el.value;
        freshRef.current = true;
      }
      const max = el.maxLength > 0 ? Math.min(el.maxLength, PAD_MAX_LENGTH) : PAD_MAX_LENGTH;
      const dec = allowsDecimals(el);
      const next = applyKey(bufferRef.current, key, { fresh: freshRef.current, decimals: dec, maxLength: max });
      if (!(key === "." && !dec)) freshRef.current = false;
      bufferRef.current = next;
      setBuffer(next);
      // A number input holds no trailing point ("5." is not a number yet); the pad's own buffer keeps it.
      const out = el.type === "number" && next.endsWith(".") ? next.slice(0, -1) : next;
      if (el.value !== out) {
        writingRef.current = true;
        nativeValueSetter()?.call(el, out);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        writingRef.current = false;
      }
      lastWrittenRef.current = el.value;
    },
    [closePad]
  );

  // The pad follows the global listeners only on a desktop / touch till; phones and tablets keep their own keyboard.
  useEffect(() => {
    if (mobileOs !== false) return;
    let lastType = "keyboard";
    let lastAt = -Infinity;
    let lastDown: Element | null = null;
    const inPad = (n: EventTarget | null) => n instanceof Element && n.closest("[data-numpad-root]") !== null;
    const pointerFor = () => (performance.now() - lastAt < POINTER_MEMORY_MS ? lastType : "keyboard");

    const onPointerDown = (e: PointerEvent) => {
      if (inPad(e.target)) return;
      lastType = e.pointerType;
      lastAt = performance.now();
      lastDown = e.target instanceof Element ? e.target : null;
      const el = e.target;
      // Tapping a field that already has the focus (after "Done") brings the pad back.
      if (el instanceof HTMLInputElement && el === document.activeElement && fieldRef.current !== el && isNumericField(el) && shouldOpenPad({ mode: modeRef.current, mobileOs: false, pointerType: e.pointerType })) {
        openFor(el);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !isNumericField(el)) {
        // Another kind of field: the pad steps aside.
        if (fieldRef.current && el instanceof Element && !inPad(el) && isTextEntry(el)) closePad();
        return;
      }
      // Already open (Done not pressed): follow the cashier to the next number field, whatever pointer was used.
      if (fieldRef.current) {
        if (modeRef.current !== "off") openFor(el);
        return;
      }
      if (shouldOpenPad({ mode: modeRef.current, mobileOs: false, pointerType: pointerFor() })) openFor(el);
    };
    const onFocusOut = (e: FocusEvent) => {
      const current = fieldRef.current;
      if (!current || e.target !== current) return;
      const next = e.relatedTarget;
      if (inPad(next)) return;
      if (next instanceof HTMLInputElement && isNumericField(next)) return; // focusin moves the pad there
      if (next instanceof Element && isTextEntry(next)) {
        closePad();
        return;
      }
      // Focus went to a button or an empty area. A tap inside the same dialog / host keeps the pad (a quick-amount chip, a tab).
      const scope = current.closest("[data-numpad-host], [role='dialog'], [data-radix-popper-content-wrapper]");
      if (scope && lastDown && performance.now() - lastAt < 800 && scope.contains(lastDown)) return;
      closePad();
    };
    const onInput = (e: Event) => {
      const el = fieldRef.current;
      if (!el || e.target !== el || writingRef.current) return;
      // The real keyboard typed: its value wins.
      bufferRef.current = el.value;
      lastWrittenRef.current = el.value;
      freshRef.current = false;
      setBuffer(el.value);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("input", onInput, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("input", onInput, true);
    };
  }, [mobileOs, openFor, closePad]);

  // Settings changed to Off (or the device turned out to be a phone): close right away.
  useEffect(() => {
    if (mobileOs === true || mode === "off") closePad();
  }, [mobileOs, mode, closePad]);

  // Lets the dialog's keyboard button open the pad on a field whatever the mode.
  useEffect(() => {
    if (mobileOs !== false) {
      numpadController.open = () => {};
      numpadController.close = () => {};
      return;
    }
    numpadController.open = openFor;
    numpadController.close = closePad;
    return () => {
      numpadController.open = () => {};
      numpadController.close = () => {};
    };
  }, [mobileOs, openFor, closePad]);

  useEffect(() => {
    setPadSnapshot({ open: field !== null, inSlot: field !== null && slot !== null });
  }, [field, slot]);

  // Safety net: the field left the screen (its tab or dialog closed) without a blur.
  useEffect(() => {
    if (!field) return;
    const id = window.setInterval(() => {
      if (!field.isConnected) closePad();
    }, 400);
    return () => window.clearInterval(id);
  }, [field, closePad]);

  useEffect(() => () => releaseField(), [releaseField]);

  // Floating placement: under the field, above when there is no room, beside it as a last resort; docked to the bottom on narrow screens.
  const floating = field !== null && slot === null;
  useLayoutEffect(() => {
    if (!floating || !field) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const rect = field.getBoundingClientRect();
      const h = rootRef.current?.offsetHeight || PAD_ESTIMATE_HEIGHT;
      const vw = window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      if (vw < DOCK_BELOW) {
        document.documentElement.style.setProperty("--numpad-h", `${h}px`);
        document.documentElement.setAttribute("data-numpad-docked", "");
        revealAbove(field, vh - h - 12);
        setPos((p) => (p && p.docked ? p : { docked: true, top: 0, left: 0 }));
        return;
      }
      const rtl = document.documentElement.dir === "rtl";
      const clampX = (x: number) => Math.max(8, Math.min(x, vw - PAD_WIDTH - 8));
      let left = clampX(rtl ? rect.right - PAD_WIDTH : rect.left);
      let top: number;
      if (vh - rect.bottom - 8 >= h) top = rect.bottom + 6;
      else if (rect.top - 8 >= h) top = rect.top - h - 6;
      else if (rect.right + 8 + PAD_WIDTH <= vw) {
        left = rect.right + 8;
        top = Math.max(8, Math.min(rect.top, vh - h - 8));
      } else if (rect.left - 8 - PAD_WIDTH >= 8) {
        left = rect.left - 8 - PAD_WIDTH;
        top = Math.max(8, Math.min(rect.top, vh - h - 8));
      } else {
        top = Math.max(8, vh - h - 8);
        revealAbove(field, top - 6);
      }
      setPos((p) => (p && !p.docked && p.top === top && p.left === left ? p : { docked: false, top, left }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    schedule();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(field);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      ro?.disconnect();
      document.documentElement.removeAttribute("data-numpad-docked");
      document.documentElement.style.removeProperty("--numpad-h");
    };
  }, [floating, field]);

  // The pad must never take the focus nor count as a tap "outside" for a dialog, sheet or popover underneath:
  // native listeners (a React handler would run too late for Radix's document listener).
  const setRoot = useCallback((node: HTMLDivElement | null) => {
    rootRef.current = node;
    if (!node) return;
    const keepFocus = (e: Event) => e.preventDefault();
    node.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    node.addEventListener("mousedown", keepFocus);
    node.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  }, []);

  // Exit animation (visual only, no state involved): when the pad closes, the last floating panel is shown once more as an inert
  // snapshot (pointer-events none, opacity only so it cannot become a containing block) and fades out in ~100ms, then goes.
  // Every state transition above and below is unchanged; with motion off no snapshot is ever shown.
  const lastPanel = useRef<ReactElement | null>(null);
  const [ghost, setGhost] = useState(false);
  useEffect(() => {
    if (field) {
      setGhost(false);
      return;
    }
    if (!lastPanel.current || !motionEnabledNow()) {
      lastPanel.current = null;
      return;
    }
    setGhost(true);
    const id = window.setTimeout(() => {
      lastPanel.current = null;
      setGhost(false);
    }, 110);
    return () => window.clearTimeout(id);
  }, [field]);

  if (typeof document === "undefined") return null;
  /* eslint-disable react-hooks/refs -- the exit snapshot is a render-time read by design: it is the last panel that was drawn */
  if (!field) {
    if (!ghost || !lastPanel.current) return null;
    return createPortal(
      <div key="pad-exit" aria-hidden className="pointer-events-none animate-[fade-out_100ms_var(--ease-in)_both]">
        {cloneElement(lastPanel.current, { ref: null } as never)}
      </div>,
      document.body
    );
  }
  /* eslint-enable react-hooks/refs */

  const rtl = document.documentElement.dir === "rtl";
  const panel = (
    <div
      ref={setRoot}
      data-numpad-root
      dir="ltr"
      role="group"
      aria-label={t("numpad.title")}
      style={floating && pos && !pos.docked ? { top: pos.top, left: pos.left, width: PAD_WIDTH } : undefined}
      className={cn(
        "pointer-events-auto select-none space-y-2 bg-slate-900 p-2.5 text-white shadow-2xl [touch-action:manipulation]",
        floating ? "fixed z-[200]" : "rounded-2xl",
        floating && (pos?.docked ? "inset-x-0 bottom-0 rounded-t-2xl pb-[max(0.625rem,env(safe-area-inset-bottom))]" : "rounded-2xl"),
        floating && !pos && "invisible",
        // Fades/scales in from the field (140ms); the inline slot variant only fades.
        floating ? (pos?.docked ? "origin-bottom animate-pad-in" : "origin-top animate-pad-in") : "animate-fade-in"
      )}
    >
      <div className="flex items-end justify-between gap-3 px-1" dir={rtl ? "rtl" : "ltr"}>
        <p className="min-w-0 truncate text-xs text-slate-300">
          {t("numpad.typingInto")}
          {label ? <>: <b className="font-semibold text-white">{label}</b></> : null}
        </p>
        <bdi dir="ltr" className={cn("max-w-[55%] shrink-0 truncate text-2xl font-bold tabular-nums", buffer === "" && "text-slate-500")}>
          {buffer || "0"}
        </bdi>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {ROWS.flat().map((key) => {
          const fn = key === "clear" || key === "back" || key === "00" || key === "000" || key === ".";
          const off = key === "." && !decimals;
          return (
            <button
              key={key}
              type="button"
              tabIndex={-1}
              disabled={off}
              aria-label={key === "back" ? t("numpad.backspace") : key === "clear" ? t("numpad.clear") : undefined}
              onClick={() => {
                playSound("key");
                press(key);
              }}
              className={cn(
                "grid min-h-[56px] place-items-center rounded-xl text-2xl font-bold press [--press-scale:0.95] [touch-action:manipulation] disabled:opacity-30",
                fn ? "bg-slate-800 text-lg text-slate-200 active:bg-slate-700" : "bg-slate-700 text-white active:bg-slate-600"
              )}
            >
              {key === "back" ? <Delete className="h-6 w-6" aria-hidden /> : key === "clear" ? "C" : key}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        tabIndex={-1}
        onClick={closePad}
        className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-lg font-bold text-primary-foreground [touch-action:manipulation] active:opacity-90"
      >
        <Check className="h-5 w-5" aria-hidden />
        {t("numpad.done")}
      </button>
    </div>
  );

  // Only the floating pad (portalled to <body>) leaves a snapshot; the inline slot variant just goes.
  // eslint-disable-next-line react-hooks/refs -- remember the last drawn panel for the exit snapshot
  lastPanel.current = slot ? null : panel;
  return createPortal(panel, slot ?? document.body);
}
