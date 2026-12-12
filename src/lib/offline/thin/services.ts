import { FEATURES } from "@/lib/features";
import type { ThinArea } from "@/lib/offline/thin/types";

const BLINK_CASH_LIST = ["/blink-cash", "/blink-cash/pay", "/blink-cash/transactions", "/blink-cash/activity", "/blink-cash/withdraw"];
const BLINK_CASH_ITEMS: ThinArea["items"] = [
  { test: /^\/blink-cash\/dues\/[^/]+$/, key: "/blink-cash/dues/[id]" },
  { test: /^\/blink-cash\/payments\/[^/]+$/, key: "/blink-cash/payments/[id]" },
  { test: /^\/blink-cash\/withdrawals\/[^/]+$/, key: "/blink-cash/withdrawals/[id]" },
];
const EARNINGS_LIST = ["/earnings", "/earnings/operations"];
const EARNINGS_ITEMS: ThinArea["items"] = [{ test: /^\/earnings\/operations\/[^/]+$/, key: "/earnings/operations/[id]" }];
const FLEXY_LIST = ["/flexy", "/flexy/history", "/flexy/wallet"];

/**
 * The `services` area (Blink Cash, Earnings, Flexy). Every page is "open and read offline, act online": nothing is queued.
 * Static pages beside an item pattern (`/blink-cash/pay`, `/blink-cash/transactions`, `/blink-cash/activity`, `/blink-cash/withdraw`)
 * are in `list`, which is matched before the item patterns, and the item patterns only match `dues/<id>`, `payments/<id>` and
 * `withdrawals/<id>` (two segments), so they never clash.
 *
 * The three `/flexy*` pages are converted but the feature switch (`FEATURES.flexy`) is off today: the middleware redirects them
 * to `/pos`, and a cached or warmed shell would be that redirect. So they are registered ONLY while the switch is on
 * (`buildServicesArea`); flipping the switch registers and warms them with no other change.
 */
export function buildServicesArea(features: { flexy: boolean } = FEATURES): ThinArea {
  const flexy = features.flexy;
  const list = [...BLINK_CASH_LIST, ...EARNINGS_LIST, ...(flexy ? FLEXY_LIST : [])];
  return {
    list,
    items: [...BLINK_CASH_ITEMS, ...EARNINGS_ITEMS],
    warm: [...list, "/blink-cash/dues/shell", "/blink-cash/payments/shell", "/blink-cash/withdrawals/shell", "/earnings/operations/shell"],
  };
}

export const services: ThinArea = buildServicesArea();
