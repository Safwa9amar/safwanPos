import { DEFAULT_EARNINGS_QUERY, DUES_KEY, EARNINGS_STORES_KEY, FLEXY_OVERVIEW_KEY, FLEXY_TILL_ROLES, FLEXY_WALLET_KEY, OWNER_ONLY, earningsKey, localDay } from "@/lib/offline/services";
import { loadDues, loadEarnings, loadFlexyOverview, loadScopeStores, loadWalletOverview } from "@/lib/offline/services-loaders";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Services area (`/blink-cash`, `/earnings`, `/flexy`): the default view of each page. Each fetcher is the page's own
 * (`services-loaders.ts`, called by `hooks/use-services-data.ts` and the flexy clients) and each key comes from the page's builder.
 * Not warmed: a payment's status page (`services.payment.<id>`), the pay-form method lists (they call the payment provider), the flexy
 * order history views (several filters). Flexy is behind `FEATURES.flexy`.
 */
export const servicesWarmers: WarmerList = (now) => [
  // useDues()
  { key: DUES_KEY, minRole: OWNER_ONLY, fetch: loadDues },
  // useEarnings(<the page's default query>): the key carries the day / month / year for the clock-dependent periods
  { key: earningsKey(DEFAULT_EARNINGS_QUERY, localDay(now)), minRole: OWNER_ONLY, fetch: () => loadEarnings(DEFAULT_EARNINGS_QUERY) },
  // useScopeStores()
  { key: EARNINGS_STORES_KEY, minRole: OWNER_ONLY, fetch: loadScopeStores },
  { key: FLEXY_OVERVIEW_KEY, minRole: FLEXY_TILL_ROLES, feature: "flexy", fetch: loadFlexyOverview },
  { key: FLEXY_WALLET_KEY, minRole: OWNER_ONLY, feature: "flexy", fetch: loadWalletOverview },
];
