"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { useAuth } from "@/context/auth-context";
import { useLockTill } from "@/hooks/use-lock-till";
import { isShortcutRecording, useShortcut, useShortcuts } from "@/hooks/use-shortcuts";
import { FEATURES } from "@/lib/features";
import { navForRole } from "@/lib/nav-model";
import { comboOf, navShortcutId } from "@/lib/shortcuts/model";

/**
 * The shortcuts that work on every screen: lock the till, and open any sidebar link this person can see
 * (Settings > Keyboard shortcuts). A link opened from the keyboard shows the same loading bar as a click.
 */
export function GlobalShortcuts() {
  const router = useRouter();
  const { user } = useAuth();
  const { lock, pending } = useLockTill();
  const { combos } = useShortcuts();
  useShortcut("lock", () => {
    if (!pending) lock();
  });

  /**
   * combo -> page, for the links this person's role has. Flexy links are included without asking the server
   * whether Flexy is on: they have no default keys, and a switched-off page sends back to the till anyway.
   */
  const pages = useMemo(() => {
    const map = new Map<string, string>();
    for (const area of navForRole(user?.posRole, FEATURES, { flexy: true })) {
      for (const page of area.pages) {
        const combo = combos[navShortcutId(page.href)];
        if (combo) map.set(combo, page.href);
      }
    }
    return map;
  }, [user?.posRole, combos]);

  useEffect(() => {
    if (pages.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutRecording() || e.repeat || e.isComposing) return;
      const combo = comboOf(e);
      const href = combo ? pages.get(combo) : undefined;
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      // Already there: nothing to load (the bar would wait for a route change that never comes).
      if (window.location.pathname + window.location.search === href) return;
      startNavigationProgress();
      router.push(href);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pages, router]);

  return null;
}
