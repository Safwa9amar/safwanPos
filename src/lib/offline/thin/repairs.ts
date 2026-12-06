import { FEATURES } from "@/lib/features";
import { emptyArea, type ThinArea } from "@/lib/offline/thin/types";

/**
 * The `repairs` area's offline shells. `/repairs/purchases` and `/repairs/stats` are static pages beside `/repairs/[id]`
 * (`stats` is declared a sibling so the item pattern never claims it; `purchases` is already a shared sibling name);
 * `/repairs/[id]/print` is an item sub-page with its own shell key.
 *
 * `FEATURES.repairs` is off today: while it is, NOTHING is registered, so the service worker never caches and the app never
 * warms these URLs (the middleware sends them back to the till, and a cached redirect would be served as the page). Switching the
 * flag on registers everything with no other change.
 */
export function buildRepairsArea(enabled: boolean): ThinArea {
  if (!enabled) return emptyArea();
  return {
    list: ["/repairs", "/repairs/purchases", "/repairs/stats"],
    items: [
      { test: /^\/repairs\/[^/]+$/, key: "/repairs/[id]" },
      { test: /^\/repairs\/[^/]+\/print$/, key: "/repairs/[id]/print" },
    ],
    warm: ["/repairs", "/repairs/purchases", "/repairs/stats", "/repairs/shell", "/repairs/shell/print"],
    siblings: ["stats"],
  };
}

export const repairs = buildRepairsArea(FEATURES.repairs);
