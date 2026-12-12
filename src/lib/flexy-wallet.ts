// Flexy wallet (owner): pure helpers. No React, no server calls.
import type { WalletEntry } from "@/lib/blink/types/flexy";

export const WALLET_POLL_MS = 3000;
/** The return page polls the payment this long, then says "still pending". */
export const WALLET_POLL_MAX_MS = 60 * 1000;
export const WALLET_PAGE_SIZE = 20;

/** The server's own bounds are the source of truth (GET /topup-options); these are the fallback / client pre-check. */
export const WALLET_MIN = 500;
export const WALLET_MAX = 200_000;

/** A whole-dinar amount typed in the box: digits only (spaces / separators ignored). null when empty or not a number. */
export function parseAmount(input: string): number | null {
  const digits = input.replace(/[\s.,]/g, "");
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}

export const amountInRange = (n: number | null, min = WALLET_MIN, max = WALLET_MAX): n is number =>
  n != null && Number.isInteger(n) && n >= min && n <= max;

/** A checkout URL we are willing to navigate the browser to. */
export function safeCheckoutUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The payment id the return page was opened with (`?payment=<uuid>`), or null. */
export function returnedPaymentId(raw: string | null | undefined): string | null {
  return raw && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export interface EntryLabel {
  /** i18n key under `flexy.wallet.kind.*` */
  key: string;
  params?: Record<string, string>;
  /** Free text shown under the label (the staff's reason). */
  note?: string | null;
  /** A phone number to render left-to-right. */
  phone?: string | null;
}

/** How a ledger line is described to the merchant. */
export function entryLabel(e: Pick<WalletEntry, "kind" | "amount" | "memo" | "order"> & Partial<Pick<WalletEntry, "store_order" | "transaction">>): EntryLabel {
  switch (e.kind) {
    case "order_earning":
      return { key: "flexy.wallet.kind.order_earning", note: e.store_order?.store_name ?? null };
    case "order_payment":
      return { key: "flexy.wallet.kind.order_payment", note: e.store_order?.store_name ?? null };
    case "opening_balance":
      return { key: "flexy.wallet.kind.opening_balance" };
    case "offer_bonus":
      return { key: "flexy.wallet.kind.offer_bonus" };
    case "challenge_reward":
      return { key: "flexy.wallet.kind.challenge_reward" };
    case "trip":
      return { key: "flexy.wallet.kind.trip" };
    case "topup_online":
      return { key: "flexy.wallet.kind.topup_online" };
    case "adjustment":
      return { key: e.amount >= 0 ? "flexy.wallet.kind.staff_credit" : "flexy.wallet.kind.staff_debit", note: e.memo };
    case "flexy_purchase":
      if (e.order?.kind === "topup") return { key: "flexy.wallet.kind.flexy_topup", params: { operator: cap(e.order.operator ?? "") }, phone: e.order.phone };
      return { key: "flexy.wallet.kind.flexy_card", params: { name: e.order?.voucher_name ?? e.memo ?? "" } };
    case "flexy_refund":
      return { key: "flexy.wallet.kind.flexy_refund" };
    case "deposit":
      return { key: "flexy.wallet.kind.deposit" };
    case "withdrawal":
      return { key: "flexy.wallet.kind.withdrawal", note: e.transaction?.shop_name ?? null };
    case "reversal":
      return { key: "flexy.wallet.kind.reversal", note: e.memo };
    default:
      return { key: "flexy.wallet.kind.other", note: e.memo };
  }
}

/** Error code -> `flexy.wallet.error.*` key. */
export function walletErrorKey(code: string | null | undefined): string {
  const known = ["topup_unavailable", "invalid_amount", "method_unavailable", "online_min_amount", "gateway_error", "pos_role_denied"];
  return code && known.includes(code) ? `flexy.wallet.error.${code}` : "flexy.error.generic";
}
