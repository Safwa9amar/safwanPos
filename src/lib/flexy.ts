// Flexy (airtime) + cards: the pure helpers the till uses. No React, no server calls.
import { z } from "zod";

import type { FlexyErrorCode, FlexyOperator, FlexyOrder, FlexyStatus } from "@/lib/blink/types/flexy";

export const TOPUP_MIN = 10;
export const TOPUP_MAX = 5000;
/** The status screen polls the order this often... */
export const POLL_MS = 3000;
/** ...for this long, then says "we'll keep checking". */
export const POLL_MAX_MS = 2 * 60 * 1000;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ─── Phone ───────────────────────────────────────────────────────────

/** Digits typed so far without the country / trunk prefix: "0771", "+213 771", "00213771" -> "771". */
export function nationalDigits(input: string): string {
  let d = String(input ?? "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("00213")) d = d.slice(5);
  else if (d.startsWith("213") && d.length > 9) d = d.slice(3);
  else if (d.startsWith("0")) d = d.slice(1);
  return d.replace(/\D/g, "");
}

/** A complete Algerian mobile number: 9 digits starting 5, 6 or 7 (no leading 0). */
export const isCompleteNumber = (national: string) => /^[567]\d{8}$/.test(national);

const stripZero = (p: string) => p.replace(/^0/, "");
const FALLBACK: Record<string, string[]> = { mobilis: ["6"], djezzy: ["7"], ooredoo: ["5"] };

/** The operator whose prefix the digits typed so far start with (live while typing); null when none / unknown. */
export function detectOperator(input: string, operators: Pick<FlexyOperator, "key" | "first_number">[]): string | null {
  const national = nationalDigits(input);
  if (!national) return null;
  for (const o of operators) {
    const prefixes = (o.first_number.length ? o.first_number : FALLBACK[o.key] ?? []).map((p) => stripZero(String(p))).filter(Boolean);
    if (prefixes.some((p) => national.startsWith(p) || (national.length < p.length && p.startsWith(national)))) return o.key;
  }
  return null;
}

/** Does this full number belong to `op` (prefix, and a length the operator allows with or without the 0)? */
export function numberMatchesOperator(input: string, op: Pick<FlexyOperator, "key" | "first_number" | "number_length">): boolean {
  const national = nationalDigits(input);
  if (!isCompleteNumber(national)) return false;
  const prefixes = (op.first_number.length ? op.first_number : FALLBACK[op.key] ?? []).map((p) => stripZero(String(p))).filter(Boolean);
  if (!prefixes.some((p) => national.startsWith(p))) return false;
  // Chargily sends lengths as strings ("9"): compare as numbers.
  const lengths = (op.number_length.length ? op.number_length : [9]).map(Number).filter((n) => n > 0);
  return (lengths.length ? lengths : [9]).some((l) => l === national.length || l === national.length + 1);
}

/** 0XXX XX XX XX for display. */
export function formatLocalNumber(input: string): string {
  // Mid-typing: a lone leading 0 (or an international prefix) must survive the re-format.
  if (/^(0|00|\+\d*)$/.test(input.trim())) return input.trim();
  const n = nationalDigits(input);
  if (!n) return "";
  const d = `0${n}`.slice(0, 10);
  return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean).join(" ");
}

// ─── Amount + price ──────────────────────────────────────────────────

export const topupSchema = (min = TOPUP_MIN, max = TOPUP_MAX) =>
  z.object({
    phone: z.string().refine((v) => isCompleteNumber(nationalDigits(v)), { message: "invalid_number" }),
    value: z.coerce.number().int().min(min, "invalid_amount").max(max, "invalid_amount"),
  });

/** Price of a plain top-up from the commission the server reports. Display only; the server recomputes it. */
export function merchantPrice(face: number, commissionPct: number): number {
  const pct = Number.isFinite(commissionPct) ? Math.min(Math.max(commissionPct, 0), 99.99) : 0;
  return round2(face * (1 - pct / 100));
}

/** "Customer pays X · you pay Y · your profit Z". */
export function priceSummary(face: number, price: number) {
  return { customerPays: round2(face), youPay: round2(price), profit: round2(face - price) };
}

// ─── Status + errors ─────────────────────────────────────────────────

/** Still being worked on (the status screen keeps polling). */
export const isOpenStatus = (s: FlexyStatus) => s === "pending" || s === "unknown";
export type StatusTone = "success" | "warning" | "destructive" | "muted";
export function statusTone(s: FlexyStatus): StatusTone {
  if (s === "sent") return "success";
  if (s === "pending" || s === "unknown") return "warning";
  return "destructive"; // failed / rejected / expired / refunded
}

/** i18n key of the plain-words message for an error code (falls back to a generic one). */
export function errorKey(code: string | null | undefined): string {
  const known: FlexyErrorCode[] = [
    "flexy_unavailable",
    "service_unavailable",
    "insufficient_balance",
    "wallet_frozen",
    "invalid_number",
    "operator_mismatch",
    "invalid_amount",
    "not_found",
    "out_of_stock",
    "number_cooldown",
    "rate_limited",
    "mode_inactive",
    "order_failed",
  ];
  return known.includes(code as FlexyErrorCode) ? `flexy.error.${code}` : "flexy.error.generic";
}

/** One uuid per ATTEMPT: a retry of the same attempt reuses it so the server never charges twice. */
export const newIdempotencyKey = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Group a card key / serial for reading aloud: "AAAA1111BBBB" -> "AAAA 1111 BBBB". */
export const groupKey = (key: string) => key.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");

/** Brand colours of the operator tiles (fallback when the catalog has no logo). */
export function operatorTheme(key: string): { tile: string; chip: string } {
  switch (key) {
    case "mobilis":
      return { tile: "border-green-600/40 bg-green-600/10 text-green-700 dark:text-green-400", chip: "bg-green-600 text-white" };
    case "djezzy":
      return { tile: "border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-400", chip: "bg-red-600 text-white" };
    case "ooredoo":
      return { tile: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400", chip: "bg-orange-500 text-white" };
    default:
      return { tile: "border-border bg-muted text-foreground", chip: "bg-foreground text-background" };
  }
}

/** Receipt-able orders: delivered ones only. */
export const isDelivered = (o: Pick<FlexyOrder, "status">) => o.status === "sent";
