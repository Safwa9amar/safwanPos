import { getDues } from "@/app/blink-cash/actions";
import { getEarnings, getScopeStores } from "@/app/earnings/actions";
import { getFlexyOverview } from "@/app/flexy/actions";
import { getWalletOverview } from "@/app/flexy/wallet/actions";
import { DEFAULT_EARNINGS_QUERY, DUES_KEY, EARNINGS_STORES_KEY, FLEXY_OVERVIEW_KEY, FLEXY_TILL_ROLES, FLEXY_WALLET_KEY, OWNER_ONLY, earningsKey, localDay } from "@/lib/offline/services";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Services area (`/blink-cash`, `/earnings`, `/flexy`): the default view of each page, copied from `hooks/use-services-data.ts` and the
 * flexy clients. Not warmed: a payment's status page (`services.payment.<id>`), the pay-form method lists (they call the payment
 * provider), the flexy order history views (several filters). Flexy is behind `FEATURES.flexy`.
 */
export const servicesWarmers: WarmerList = (now) => [
  // useDues()
  { key: DUES_KEY, minRole: OWNER_ONLY, fetch: async () => ensureOk(await getDues()).data },
  // useEarnings(DEFAULT_EARNINGS_QUERY): the key carries the day for "today" / "this week" periods
  { key: earningsKey(DEFAULT_EARNINGS_QUERY, localDay(now)), minRole: OWNER_ONLY, fetch: async () => ensureOk(await getEarnings(DEFAULT_EARNINGS_QUERY)).data },
  // useScopeStores()
  {
    key: EARNINGS_STORES_KEY,
    minRole: OWNER_ONLY,
    fetch: async () => {
      const stores = await getScopeStores();
      if (stores.length === 0) throw new SnapshotFetchError("no stores");
      return stores;
    },
  },
  { key: FLEXY_OVERVIEW_KEY, minRole: FLEXY_TILL_ROLES, feature: "flexy", fetch: async () => ensureOk(await getFlexyOverview()).data },
  { key: FLEXY_WALLET_KEY, minRole: OWNER_ONLY, feature: "flexy", fetch: async () => ensureOk(await getWalletOverview()).data },
];
