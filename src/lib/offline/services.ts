/**
 * Pure helpers of the `services` area (Blink Cash, Flexy, Earnings) for the offline snapshots: keys, lookups in saved lists,
 * the earnings query from the URL. Everything in this area is owner / till-level money data: read offline, never queued.
 */
import type { Access } from "@/lib/offline/roles";
import { snapKey } from "@/lib/offline/snapshots";
import { parseEarningsSearch, type ApiEarnings, type ApiOperation, type DuesOverview, type DuesTransaction, type EarningsQuery } from "@/lib/blink/types/money";

/** Blink Cash, Earnings and the Flexy wallet are owner-only (middleware). */
export const OWNER_ONLY: Access = "owner";
/** `/flexy` and `/flexy/history`: owner, manager and cashier (the one odd gate). */
export const FLEXY_TILL_ROLES: Access = "perm:flexy";

export const DUES_KEY = "services.dues";
export const PAY_ONLINE_METHODS_KEY = "services.pay.online";
export const PAY_MANUAL_METHODS_KEY = "services.pay.manual";
export const EARNINGS_STORES_KEY = "services.earnings.stores";
export const FLEXY_OVERVIEW_KEY = "services.flexy.overview";
export const FLEXY_WALLET_KEY = "services.flexy.wallet";
/** The owner's Blink Cash wallet on the Blink Cash page: balance, first ledger page, waiting withdrawals. */
export const CASH_WALLET_KEY = "services.cash.wallet";

export const paymentKey = (id: string): string => snapKey("services.payment", id);

/** Local calendar day, `YYYY-MM-DD` (never the UTC day: a shop closing at 23:30 must not roll over early). */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const DEFAULT_EARNINGS_QUERY: EarningsQuery = { period: "this_month", scope: "all" };
export const WIDEST_EARNINGS_QUERY: EarningsQuery = { period: "this_year", scope: "all" };

/**
 * One snapshot per period / scope combination. Every period that depends on the clock carries its marker in the key: the local
 * day (today, this week), the month (this month), the year (this year). A copy saved yesterday / last month / last year is never
 * shown as the current one; offline it shows "not saved yet" instead of the wrong figures.
 */
export function earningsKey(q: EarningsQuery, today: string = localDay()): string {
  return snapKey("services.earnings", {
    period: q.period,
    scope: q.scope && q.scope !== "all" ? q.scope : undefined,
    from: q.period === "custom" ? q.from : undefined,
    to: q.period === "custom" ? q.to : undefined,
    day: q.period === "today" || q.period === "this_week" ? today : undefined,
    // A calendar month / year carries its own marker too: a January copy must never be served as "this month" in February.
    month: q.period === "this_month" ? today.slice(0, 7) : undefined,
    year: q.period === "this_year" ? today.slice(0, 4) : undefined,
  });
}

export const isDefaultEarnings = (q: EarningsQuery): boolean => q.period === DEFAULT_EARNINGS_QUERY.period && q.scope === DEFAULT_EARNINGS_QUERY.scope;
export const isWidestEarnings = (q: EarningsQuery): boolean => q.period === WIDEST_EARNINGS_QUERY.period && q.scope === WIDEST_EARNINGS_QUERY.scope;

/** The earnings query of the page's URL (`?period&from&to&scope`), read on the client. */
export function earningsQueryFromSearch(search: { get(name: string): string | null } | null | undefined): EarningsQuery {
  const get = (k: string) => search?.get(k) ?? undefined;
  return parseEarningsSearch({ period: get("period"), from: get("from"), to: get("to"), scope: get("scope") });
}

/** A dues payment from the saved overview (there is no per-id endpoint). */
export function findDuesTx(overview: DuesOverview | null | undefined, id: string | null): DuesTransaction | null {
  if (!overview || !id) return null;
  return overview.transactions.find((x) => x.id === id) ?? null;
}

/** An operation from a saved earnings answer. */
export function findOperation(data: ApiEarnings | null | undefined, id: string | null): ApiOperation | null {
  if (!data || !id) return null;
  return data.operations.find((o) => o.id === id) ?? null;
}

const ONLINE_METHODS = new Set(["edahabia", "cib", "card"]);

/**
 * `/payments/<id>` ids worth a saved status page: dues paid through an online gateway (the manual ones have no payment),
 * newest first, at most `cap` (each costs one request, and a pending one makes the server look at the provider).
 * The id is the row's `paymentId`, NOT the dues row id (`GET /payments/{id}` does not know that one); rows without one are skipped.
 */
export function onlinePaymentIdsToPrefetch(txs: readonly DuesTransaction[], cap = 10): string[] {
  return [...txs]
    .filter((t) => ONLINE_METHODS.has(t.method) && !!t.paymentId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, cap)
    .map((t) => t.paymentId as string);
}

export type FlexyRange = "today" | "week" | "all";

/** One snapshot per default-view combination of the Flexy history (page 1 only; "more" pages are online only). */
export function flexyOrdersKey(f: { range: FlexyRange; kind: string; status: string }, today: string = localDay()): string {
  return snapKey("services.flexy.orders", { range: f.range, kind: f.kind, status: f.status, day: f.range === "all" ? undefined : today });
}

/** Local-day bounds of a history range, as ISO strings (the server filters on created_at). */
export function flexyRangeBounds(r: FlexyRange, now = new Date()): { from?: string; to?: string } {
  if (r === "all") return {};
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (r === "week") start.setDate(start.getDate() - 6);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}
