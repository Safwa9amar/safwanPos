import { roundMoney } from "@/lib/money";

/** Stamp duty (droit de timbre) on invoices paid in cash. The law's rates change, so the shop's settings carry them. */
export type StampMode = "none" | "cash";

export interface StampSettings {
  stampMode: StampMode;
  /** Percent of the total incl. VAT. */
  stampRate: number;
  stampMin: number;
  /** null = no ceiling. */
  stampMax: number | null;
}

/** The rate used when the shop turns the stamp on and sets none. The only number about the law in the code. */
export const DEFAULT_STAMP_RATE = 1;

export const NO_STAMP: StampSettings = { stampMode: "none", stampRate: DEFAULT_STAMP_RATE, stampMin: 0, stampMax: null };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Reads the `stamp_*` keys of `pos_settings` (values may be strings in the offline copy). */
export function parseStampSettings(s: Record<string, unknown> | null | undefined): StampSettings {
  if (s?.stamp_mode !== "cash") return { ...NO_STAMP };
  const rate = num(s.stamp_rate);
  const min = num(s.stamp_min);
  const max = num(s.stamp_max);
  return {
    stampMode: "cash",
    stampRate: rate !== null && rate >= 0 && rate <= 100 ? rate : DEFAULT_STAMP_RATE,
    stampMin: min !== null && min >= 0 ? min : 0,
    stampMax: max !== null && max >= 0 ? max : null,
  };
}

/**
 * The stamp duty of an invoice: 0 unless the shop charges it on cash payments and this one is cash; then `ttc x rate %`,
 * at least `stampMin`, at most `stampMax` (when set), rounded to 2 decimals. The cashier may still edit the amount.
 */
export function stampDuty(ttc: number, paymentMode: string, settings: Partial<StampSettings> | null | undefined): number {
  if (!settings || settings.stampMode !== "cash" || paymentMode !== "cash") return 0;
  if (!Number.isFinite(ttc) || ttc <= 0) return 0;
  const rate = settings.stampRate ?? DEFAULT_STAMP_RATE;
  let stamp = (ttc * rate) / 100;
  const min = settings.stampMin ?? 0;
  if (stamp < min) stamp = min;
  if (settings.stampMax !== null && settings.stampMax !== undefined && stamp > settings.stampMax) stamp = settings.stampMax;
  return roundMoney(stamp);
}
