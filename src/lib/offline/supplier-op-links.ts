import type { OpLink } from "@/lib/offline/op-links";

/*
 * Stage 3B entries for the depends-on registry. Kept apart from `op-links.ts` so that file is not edited here.
 * When wired in (plan Task B5), `op-links.ts` spreads this object into `OP_LINKS`:
 *   export const OP_LINKS = { ...CATALOG_LINKS, ...SUPPLIER_OP_LINKS };
 */

const one = (v: unknown): string[] => (typeof v === "string" && v ? [v] : []);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const idsOf = (rows: unknown, key: string) => list(rows).flatMap((r) => one(r[key]));
const num = (v: unknown) => Number(v ?? 0);

export const SUPPLIER_OP_LINKS: Record<string, OpLink> = {
  "supplier.create": { creates: (p) => one(p?.supplier_id) },
  "supplier.update": { refs: (p) => one(p?.supplier_id) },
  "supplier.delete": { refs: (p) => one(p?.supplier_id) },
  "supplier.payment.create": { creates: (p) => one(p?.payment_id), refs: (p) => one(p?.supplier_id) },
  "supplier.payment.update": { refs: (p) => one(p?.payment_id) },
  "supplier.payment.delete": { refs: (p) => one(p?.payment_id) },
  "po.create": {
    creates: (p) => one(p?.po_id),
    refs: (p) => [...one(p?.supplier_id), ...idsOf(p?.items, "product_id")],
    movements: (p, productId) =>
      p?.receive_now
        ? list(p.items).filter((i) => i.product_id === productId).map((i) => ({ qty: num(i.quantity), reason: "purchase_receive", sub_reason: null, note: null }))
        : [],
  },
  "po.receive": {
    refs: (p) => [...one(p?.po_id), ...idsOf(p?.lines, "product_id")],
    movements: (p, productId) => list(p?.lines).filter((l) => l.product_id === productId).map((l) => ({ qty: num(l.received_now), reason: "purchase_receive", sub_reason: null, note: null })),
  },
  "po.delete": { refs: (p) => one(p?.po_id) },
  "directPurchase.create": {
    creates: (p) => one(p?.purchase_id),
    refs: (p) => idsOf(p?.items, "product_id"),
    movements: (p, productId) => list(p?.items).filter((i) => i.product_id === productId).map((i) => ({ qty: num(i.quantity), reason: "direct_purchase", sub_reason: null, note: null })),
  },
  "directPurchase.delete": { refs: (p) => one(p?.purchase_id) },
};

/**
 * Where an id that can be merged into an existing row sits in each payload. `alias-apply.ts` holds one entity
 * and flat fields per kind; purchases carry a supplier AND product ids inside a list, hence this richer spec.
 */
export interface AliasSpec {
  entity: "supplier" | "product";
  fields?: string[];
  /** An array of objects, each with the id under `key`. */
  list?: { field: string; key: string };
}
export const SUPPLIER_ALIAS_SPECS: Record<string, AliasSpec[]> = {
  "supplier.update": [{ entity: "supplier", fields: ["supplier_id"] }],
  "supplier.delete": [{ entity: "supplier", fields: ["supplier_id"] }],
  "supplier.payment.create": [{ entity: "supplier", fields: ["supplier_id"] }],
  "po.create": [{ entity: "supplier", fields: ["supplier_id"] }, { entity: "product", list: { field: "items", key: "product_id" } }],
  "po.receive": [{ entity: "product", list: { field: "lines", key: "product_id" } }],
  "directPurchase.create": [{ entity: "product", list: { field: "items", key: "product_id" } }],
};

/** A waiting operation's payload with merged ids replaced by the real ones (maps from `aliasMap`). The same object when nothing changes. */
export function aliasSupplierPayload<P>(kind: string, payload: P, maps: Record<string, Map<string, string>>): P {
  const specs = SUPPLIER_ALIAS_SPECS[kind];
  if (!specs || !payload || typeof payload !== "object") return payload;
  let out: Record<string, unknown> | null = null;
  const get = () => (out ??= { ...(payload as Record<string, unknown>) });
  for (const spec of specs) {
    const map = maps[spec.entity];
    if (!map?.size) continue;
    for (const f of spec.fields ?? []) {
      const cur = (payload as Record<string, unknown>)[f];
      const real = typeof cur === "string" ? map.get(cur) : undefined;
      if (real) get()[f] = real;
    }
    if (spec.list) {
      const rows = (payload as Record<string, unknown>)[spec.list.field];
      if (Array.isArray(rows) && rows.some((r) => r && typeof r === "object" && map.has(String((r as Record<string, unknown>)[spec.list!.key])))) {
        get()[spec.list.field] = rows.map((r) => {
          const id = r && typeof r === "object" ? (r as Record<string, unknown>)[spec.list!.key] : undefined;
          const real = typeof id === "string" ? map.get(id) : undefined;
          return real ? { ...(r as object), [spec.list!.key]: real } : r;
        });
      }
    }
  }
  return (out ?? payload) as P;
}
