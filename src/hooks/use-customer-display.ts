"use client";

/*
 * HOW TO WIRE THIS INTO THE TILL  (src/components/pos/pos-page-client.tsx, about 4 lines)
 *
 *  1. Imports:
 *       import { useCustomerDisplayPublisher } from "@/hooks/use-customer-display";
 *       import { OpenDisplayButton } from "@/components/display/open-display-button";
 *       import { paidMessageOf } from "@/lib/customer-display";
 *
 *  2. Right after `const cart = useMultiCart();` (needs `user` from useAuth, already there):
 *       const display = useCustomerDisplayPublisher({
 *         storeId: user?.storeId ?? "", storeName: user?.store.name ?? "", logo: user?.store.logo ?? null,
 *         cart: cart.activeCart.items, enabled: !!user,
 *       });
 *       // `cart` lines may carry an optional `listPrice` (struck through on the display when higher than `price`).
 *
 *  3. In handleCompleteSale, right after `const result = await recordSale(...)` (before `cart.clearCartAt`):
 *       display.announcePaid(paidMessageOf(paymentType, amountPaid, result.sale.totalAmount - result.sale.discount));
 *     (`amountPaid` is the handler's own argument: the banknote typed in the dialog.)
 *
 *  4. Where the receipt dialog is closed (the place that does `setShowReceipt(false)` after a sale):
 *       display.announceIdle();
 *     (Optional: the display also returns to the welcome by itself 8 seconds after a sale.)
 *
 *  5. Anywhere in the till header / toolbar:
 *       <OpenDisplayButton onOpen={display.openDisplay} />
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  cartMessageOf,
  PAID_SCREEN_MS,
  initialDisplayStore,
  displayStateOf,
  reduceDisplay,
  type DisplayStore,
  type DisplayView,
  type PaidMessage,
  type StateMessage,
  type TillCartLine,
} from "@/lib/customer-display";
import { openDisplayTransport, type DisplayTransport } from "@/lib/customer-display-channel";

/** A scanner burst (several items within a few ms) sends one message, not one per item. */
const PUBLISH_DEBOUNCE_MS = 120;
/** The URL and the window name of the display (the same name re-uses and focuses an already open display). */
const DISPLAY_URL = "/display";
const DISPLAY_WINDOW = "blink-customer-display";

interface PublisherOptions {
  storeId: string;
  storeName: string;
  logo: string | null;
  /** The active cart's lines. `listPrice` is optional. */
  cart: readonly TillCartLine[];
  enabled?: boolean;
  /** Whole-sale discount amount, when the till knows it while the cart is open. */
  discount?: number;
  currency?: string;
}

/** Opens the display; on a second screen when the browser already has permission (never asks). */
function openDisplayWindow(): void {
  if (typeof window === "undefined") return;
  const win = window.open(DISPLAY_URL, DISPLAY_WINDOW, "popup=yes,width=1280,height=720,left=80,top=60");
  if (!win) return;
  win.focus();
  void moveToSecondScreen(win);
}

interface ScreenLike {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary?: boolean;
}

async function moveToSecondScreen(win: Window): Promise<void> {
  try {
    const w = window as unknown as { getScreenDetails?: () => Promise<{ screens: ScreenLike[]; currentScreen: ScreenLike }> };
    if (typeof w.getScreenDetails !== "function" || !navigator.permissions) return;
    // Only when the permission was already granted: this must never pop a prompt on the till.
    const status = await navigator.permissions.query({ name: "window-management" as PermissionName });
    if (status.state !== "granted") return;
    const details = await w.getScreenDetails();
    const other = details.screens.find((s) => s !== details.currentScreen && !s.isPrimary) ?? details.screens.find((s) => s !== details.currentScreen);
    if (!other) return;
    win.moveTo(other.availLeft, other.availTop);
    win.resizeTo(other.availWidth, other.availHeight);
  } catch {
    // No second screen / not allowed: the window stays where it opened.
  }
}

/**
 * Till side. Publishes the active cart (debounced), answers `hello` from a display that opened late with the
 * state it shows now, and returns the announcers. Does nothing when `enabled` is false.
 */
export function useCustomerDisplayPublisher(opts: PublisherOptions) {
  const { storeId, storeName, logo, cart, enabled = true, discount, currency } = opts;
  const transportRef = useRef<DisplayTransport | null>(null);
  const lastRef = useRef<{ msg: StateMessage; at: number } | null>(null);

  const brand = useRef({ storeName, logo });
  useEffect(() => {
    brand.current = { storeName, logo };
  }, [storeName, logo]);

  const send = useCallback((msg: StateMessage) => {
    lastRef.current = { msg, at: Date.now() };
    transportRef.current?.post(msg);
  }, []);

  // The channel lives as long as the till page does.
  useEffect(() => {
    if (!enabled || !storeId) return;
    const transport = openDisplayTransport(storeId);
    if (!transport) return;
    transportRef.current = transport;
    const stop = transport.listen((m) => {
      if (m.type !== "hello") return;
      transport.post({ type: "ping" });
      const last = lastRef.current;
      if (last) transport.post(last.msg);
    });
    transport.post({ type: "ping" });
    return () => {
      stop();
      transport.close();
      if (transportRef.current === transport) transportRef.current = null;
    };
  }, [enabled, storeId]);

  // Publish the cart whenever it changes, after a short pause.
  useEffect(() => {
    if (!enabled || !storeId) return;
    const id = window.setTimeout(() => send(cartMessageOf({ storeName, logo, currency, items: cart, discount })), PUBLISH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [enabled, storeId, storeName, logo, currency, cart, discount, send]);

  const announcePaid = useCallback((payload: Omit<PaidMessage, "type">) => send({ type: "paid", ...payload, ...brand.current }), [send]);
  const announceIdle = useCallback(() => send({ type: "idle", ...brand.current }), [send]);
  const openDisplay = useCallback(() => openDisplayWindow(), []);

  return useMemo(() => ({ announcePaid, announceIdle, openDisplay }), [announcePaid, announceIdle, openDisplay]);
}

/**
 * Display side. Subscribes, says `hello` on mount (and every few seconds until the till has answered, in case the
 * till page was still loading), and exposes what to draw. `linked` = the till has been heard.
 */
export function useCustomerDisplay(storeId: string, fallback: { storeName: string; logo: string | null }): { view: DisplayView; linked: boolean } {
  const [store, setStore] = useState<DisplayStore>({ ...initialDisplayStore, storeName: fallback.storeName, logo: fallback.logo });
  const [linked, setLinked] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!storeId) return;
    const transport = openDisplayTransport(storeId);
    if (!transport) return;
    let heard = false;
    const stop = transport.listen((m) => {
      if (m.type === "hello") return;
      heard = true;
      setLinked(true);
      const t = Date.now();
      setNow(t);
      setStore((prev) => reduceDisplay(prev, m, t));
    });
    transport.post({ type: "hello" });
    const retry = window.setInterval(() => {
      if (!heard) transport.post({ type: "hello" });
    }, 4000);
    return () => {
      window.clearInterval(retry);
      stop();
      transport.close();
    };
  }, [storeId]);

  // The thank-you ends by itself: wake up when it is due.
  useEffect(() => {
    if (store.kind !== "paid") return;
    const id = window.setTimeout(() => setNow(Date.now()), Math.max(0, store.at + PAID_SCREEN_MS - Date.now()) + 20);
    return () => window.clearTimeout(id);
  }, [store]);

  const view = useMemo(() => {
    const v = displayStateOf(store, now);
    // Nothing from the till yet: show the signed-in store's own name and logo.
    return { ...v, storeName: v.storeName || fallback.storeName, logo: v.logo ?? fallback.logo };
  }, [store, now, fallback.storeName, fallback.logo]);

  return { view, linked };
}
