// Display helpers for palette rows and the peek panel: statuses, field labels and typed values.
import type { PeekField } from "@/lib/blink/types/search";
import { formatMoney, formatNumber, toLocaleTag } from "@/lib/money";

type Has = (key: string) => boolean;

const prettify = (s: string) => s.replace(/^(search\.)?(fields\.)?/, "").replace(/[_.]+/g, " ").trim();

/** `search.status.<code>` when known, else the code with spaces. */
export function statusLabel(t: (k: string) => string, has: Has, status: string): string {
  const code = status.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const key = `search.status.${code}`;
  return has(key) ? t(key) : prettify(status);
}

/** A peek `label_key` may be `price`, `fields.price` or `search.fields.price`. */
export function fieldLabel(t: (k: string) => string, has: Has, labelKey: string): string {
  const bare = labelKey.replace(/^search\./, "").replace(/^fields\./, "");
  for (const key of [`search.fields.${bare}`, `search.${bare}`, labelKey]) if (has(key)) return t(key);
  return prettify(labelKey);
}

export interface FormattedValue {
  text: string;
  /** `tel:` href for phone values. */
  tel?: string;
  /** Render as a pill (status values). */
  chip?: boolean;
  /** Keep left-to-right inside RTL text (phones, numbers). */
  ltr?: boolean;
}

/** A date (ISO or date-only) in the viewer's locale; the raw text if it does not parse. */
export function formatDate(value: string, language: string): string {
  const t = Date.parse(value);
  if (Number.isNaN(t)) return value;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Date(t).toLocaleString(toLocaleTag(language), {
    dateStyle: "medium",
    ...(dateOnly ? {} : { timeStyle: "short" }),
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  });
}

export function formatPeekValue(
  field: Pick<PeekField, "type" | "value">,
  language: string,
  t: (k: string) => string,
  has: Has
): FormattedValue {
  const v = field.value;
  if (v === null || v === undefined || v === "") return { text: "—" };
  switch (field.type) {
    case "money": {
      const n = Number(v);
      return Number.isFinite(n) ? { text: formatMoney(n, language), ltr: false } : { text: String(v) };
    }
    case "qty": {
      const n = Number(v);
      return Number.isFinite(n) ? { text: formatNumber(n, language, { maximumFractionDigits: 3 }) } : { text: String(v) };
    }
    case "date":
      return { text: formatDate(String(v), language) };
    case "status":
      return { text: statusLabel(t, has, String(v)), chip: true };
    case "phone": {
      const raw = String(v);
      return { text: raw, tel: `tel:${raw.replace(/[^\d+]/g, "")}`, ltr: true };
    }
    default:
      return { text: String(v) };
  }
}
