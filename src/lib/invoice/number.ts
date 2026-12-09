/** The default invoice number prefix ("FA" = facture). */
export const DEFAULT_INVOICE_PREFIX = "FA";

/** 1-8 letters, digits or dashes; anything else (or nothing) falls back to the default. Letters are upper-cased. */
export function normalizeInvoicePrefix(prefix: string | null | undefined): string {
  const p = (prefix ?? "").trim();
  return /^[A-Za-z0-9-]{1,8}$/.test(p) ? p.toUpperCase() : DEFAULT_INVOICE_PREFIX;
}

/** Is this a prefix the settings accept (empty = use the default)? */
export const isValidInvoicePrefix = (prefix: string): boolean => prefix.trim() === "" || /^[A-Za-z0-9-]{1,8}$/.test(prefix.trim());

/**
 * "<prefix><yy>-<till>-<5 digits>", e.g. FA26-2-00001: the prefix, the last two digits of the year, the till's code, and the till's
 * counter for that year (it restarts at 1 every year). Past 99 999 the counter simply gets longer.
 */
export function invoiceNumber(prefix: string | null | undefined, year: number, tillCode: number, counter: number): string {
  const yy = String(((Math.trunc(year) % 100) + 100) % 100).padStart(2, "0");
  return `${normalizeInvoicePrefix(prefix)}${yy}-${tillCode}-${String(Math.max(1, Math.trunc(counter))).padStart(5, "0")}`;
}

/** The meta key of this till's invoice counter for a year (kept in the local database next to `receiptSeq`; only ever moves forward). */
export const invoiceSeqKey = (year: number): string => `invoiceSeq:${year}`;
