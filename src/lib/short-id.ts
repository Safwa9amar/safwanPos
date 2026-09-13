/**
 * A short, human-quotable reference for a record.
 *
 * Ids in this schema are cuids, whose LEADING characters encode the creation
 * timestamp — so every sale rung up in the same session shares its first eight
 * characters. Printing `id.substring(0, 8)` on receipts therefore gave a whole
 * day's sales the same visible reference, and a customer returning with one
 * could not be matched to their transaction.
 *
 * The trailing characters are the random component, so they are what makes a
 * short reference distinguishable.
 */
export function shortId(id: string | null | undefined, length = 8): string {
  // Tolerates a missing id because callers are display code, typically
  // rendering a record that is still loading or has just been cleared.
  return id ? id.slice(-length) : "";
}
