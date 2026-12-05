import type { SaveFailure } from "@/lib/offline/catalog-payloads";

/** A failed local save as the forms read it: `{ errors: {field: [text]} }` or `{ message }` (the shape the old server actions had). */
export function saveFailure(r: SaveFailure, t: (key: string, vars?: Record<string, unknown>) => string): { errors?: Record<string, string[]>; message?: string } {
  const text = r.code === "offline_blocked" ? t("offline.blocked.error") : t(`inventory.local.err.${r.code}`, { title: r.detail });
  return r.field ? { errors: { [r.field]: [text] } } : { message: text };
}
