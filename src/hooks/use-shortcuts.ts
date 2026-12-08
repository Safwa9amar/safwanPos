"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SHORTCUTS_EVENT, SHORTCUTS_KEY, comboOf, effectiveShortcuts, parseShortcutOverrides, type ShortcutOverrides } from "@/lib/shortcuts/model";

function load(): ShortcutOverrides {
  try {
    return parseShortcutOverrides(window.localStorage.getItem(SHORTCUTS_KEY));
  } catch {
    return {};
  }
}

function save(next: ShortcutOverrides) {
  try {
    window.localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the change lasts until the page is closed.
  }
  window.dispatchEvent(new Event(SHORTCUTS_EVENT));
}

/** True on a Mac (⌘ / ⌥ are shown for Ctrl / Alt). False until mounted, so server and client render the same. */
export function useIsMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), 0);
    return () => window.clearTimeout(id);
  }, []);
  return mac;
}

/** While the settings screen is recording a new key, shortcuts must not fire. */
let recording = false;
export const setShortcutRecording = (on: boolean) => {
  recording = on;
};
export const isShortcutRecording = () => recording;

/** This device's shortcut bindings. Starts from the defaults (same markup on server and client), then adopts what is stored. */
export function useShortcuts() {
  const [overrides, setOverrides] = useState<ShortcutOverrides>({});

  useEffect(() => {
    const sync = () => setOverrides(load());
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === SHORTCUTS_KEY) sync();
    };
    window.addEventListener(SHORTCUTS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SHORTCUTS_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const combos = useMemo(() => effectiveShortcuts(overrides), [overrides]);

  /** Bind `id` to `combo` ("" = off); `null` goes back to the default. */
  const setCombo = useCallback((id: string, combo: string | null) => {
    const next = { ...load() };
    if (combo === null) delete next[id];
    else next[id] = combo;
    const clean = parseShortcutOverrides(next);
    save(clean);
    setOverrides(clean);
  }, []);

  const resetAll = useCallback(() => {
    save({});
    setOverrides({});
  }, []);

  return { overrides, combos, setCombo, resetAll };
}

/**
 * Runs `handler` when the keys bound to action `id` are pressed. Works while a field has the focus
 * (every allowed combo has Ctrl / ⌘ / Alt or is a function key, so it cannot be ordinary typing).
 * The browser's own use of the keys (Ctrl+S, Ctrl+P, F12…) is cancelled.
 */
export function useShortcut(id: string, handler: () => void, enabled = true) {
  const { combos } = useShortcuts();
  const combo = combos[id];
  const fn = useRef(handler);
  useEffect(() => {
    fn.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled || !combo) return;
    const onKey = (e: KeyboardEvent) => {
      if (recording || e.repeat || e.isComposing) return;
      if (comboOf(e) !== combo) return;
      e.preventDefault();
      e.stopPropagation();
      fn.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [combo, enabled]);
}
