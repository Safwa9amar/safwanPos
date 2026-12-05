import type { UndoPlan } from "@/lib/offline/types";
import type { AliasRow } from "@/lib/offline/stock-types";

/** The payload fields that hold an id of each entity, per operation kind. 3B adds the supplier kinds. */
export const ALIASED_FIELDS: Record<string, { entity: string; fields: string[] }> = {
  "product.update": { entity: "product", fields: ["product_id"] },
  "product.delete": { entity: "product", fields: ["product_id"] },
  "stock.adjust": { entity: "product", fields: ["product_id"] },
};

/** client id -> real id, for one entity. */
export function aliasMap(rows: AliasRow[], entity: string): Map<string, string> {
  return new Map(rows.filter((r) => r.entity === entity).map((r) => [r.id, r.server_id]));
}

export interface AliasStep {
  from: string;
  to: string;
  /** rekey: keep the local row under the real id; drop: the real row is already here, remove the till's duplicate. */
  action: "rekey" | "drop";
}

/** What to do for each alias the pull brought: nothing for a row this PC does not have. `localIds` = ids in the entity's table. */
export function planAliases(rows: AliasRow[], localIds: Set<string>): AliasStep[] {
  const steps: AliasStep[] = [];
  for (const a of rows) {
    if (!localIds.has(a.id)) continue;
    steps.push({ from: a.id, to: a.server_id, action: localIds.has(a.server_id) ? "drop" : "rekey" });
  }
  return steps;
}

/** A waiting operation's payload with merged ids replaced by the real ones. Returns the same object when nothing changes. */
export function aliasPayload<P>(kind: string, payload: P, map: Map<string, string>): P {
  const spec = ALIASED_FIELDS[kind];
  if (!spec || !payload || typeof payload !== "object") return payload;
  const rec = payload as Record<string, unknown>;
  let out: Record<string, unknown> | null = null;
  for (const f of spec.fields) {
    const real = typeof rec[f] === "string" ? map.get(rec[f] as string) : undefined;
    if (real) (out ??= { ...rec })[f] = real;
  }
  return (out ?? payload) as P;
}

// ─── Waiting work that names an aliased id (the way customer-merge.ts moves customers) ───

type Dict = Record<string, unknown>;
export interface AliasMaps {
  product: Map<string, string>;
  supplier: Map<string, string>;
}

/** Tables whose row id IS the entity's id, and tables whose rows carry the id in a field. */
const ID_TABLES: Record<string, keyof AliasMaps> = { products: "product", product_costs: "product", suppliers: "supplier" };
const FIELD_TABLES: Record<string, { product?: string; supplier?: string }> = {
  stock_batches: { product: "product_id" },
  stock_movements: { product: "product_id" },
  supplier_payments: { supplier: "supplier_id" },
  supplier_credits: { supplier: "supplier_id" },
  purchase_orders: { supplier: "supplier_id" },
};

const mapId = (maps: AliasMaps, kind: keyof AliasMaps, id: unknown): string | undefined => (typeof id === "string" ? maps[kind].get(id) : undefined);

/** A row (of a plan's put) with its aliased ids replaced; the same object when nothing changes. */
function aliasRow(maps: AliasMaps, table: string, row: Dict): Dict {
  let out: Dict | null = null;
  const set = (k: string, v: unknown) => ((out ??= { ...row })[k] = v);
  const own = ID_TABLES[table];
  if (own) {
    const real = mapId(maps, own, row.id);
    if (real) set("id", real);
  }
  for (const [kind, field] of Object.entries(FIELD_TABLES[table] ?? {}) as ["product" | "supplier", string][]) {
    const real = mapId(maps, kind, row[field]);
    if (real) set(field, real);
  }
  // A purchase order row carries its lines.
  for (const f of ["items", "lines"]) {
    const rows = row[f];
    if (Array.isArray(rows) && rows.some((r) => r && typeof r === "object" && maps.product.has(String((r as Dict).product_id)))) {
      set(f, rows.map((r) => (r && typeof r === "object" && maps.product.has(String((r as Dict).product_id)) ? { ...(r as Dict), product_id: maps.product.get(String((r as Dict).product_id)) } : r)));
    }
  }
  if (typeof row.supplier_id === "string" && maps.supplier.has(row.supplier_id) && !FIELD_TABLES[table]?.supplier) set("supplier_id", maps.supplier.get(row.supplier_id));
  return out ?? row;
}

/**
 * An undo plan / saved effect with merged product and supplier ids replaced by the real ones (stock, patches,
 * deletes, puts, balances). The same object when nothing changes.
 */
export function aliasPlan(plan: UndoPlan | null | undefined, maps: AliasMaps): UndoPlan | null | undefined {
  if (!plan || (!maps.product.size && !maps.supplier.size)) return plan;
  let changed = false;
  const idOf = (table: string, id: string): string => {
    const kind = ID_TABLES[table];
    const real = kind ? maps[kind].get(id) : undefined;
    if (real) changed = true;
    return real ?? id;
  };
  const next: UndoPlan = { ...plan };
  if (plan.stock) next.stock = plan.stock.map((s) => ({ ...s, productId: idOf("products", s.productId) }));
  if (plan.deletes) next.deletes = plan.deletes.map((d) => ({ ...d, id: idOf(d.table, d.id) }));
  if (plan.patches) next.patches = plan.patches.map((p) => ({ ...p, id: idOf(p.table, p.id) }));
  if (plan.balances) next.balances = plan.balances.map((b) => ({ ...b, id: idOf(b.table, b.id) }));
  if (plan.puts)
    next.puts = plan.puts.map((p) => {
      const row = aliasRow(maps, p.table, p.row);
      if (row !== p.row) changed = true;
      return row === p.row ? p : { ...p, row };
    });
  return changed ? next : plan;
}

/** A stored sale with its stock changes (and pack-less lines) pointing at the real product ids. Same object when unchanged. */
export function aliasSaleChanges<S extends { stockChanges: { productId: string; delta: number }[] }>(sale: S, products: Map<string, string>): S {
  if (!products.size || !sale.stockChanges.some((c) => products.has(c.productId))) return sale;
  return { ...sale, stockChanges: sale.stockChanges.map((c) => (products.has(c.productId) ? { ...c, productId: products.get(c.productId)! } : c)) };
}

/** A `sale.create` payload with product ids (and pack contents) replaced. Same object when unchanged. */
export function aliasSalePayload<P>(kind: string, payload: P, products: Map<string, string>): P {
  if (kind !== "sale.create" || !products.size || !payload || typeof payload !== "object") return payload;
  const items = (payload as Dict).items;
  if (!Array.isArray(items)) return payload;
  let changed = false;
  const fix = (it: unknown): unknown => {
    if (!it || typeof it !== "object") return it;
    const rec = it as Dict;
    let out: Dict | null = null;
    if (typeof rec.product_id === "string" && products.has(rec.product_id)) (out ??= { ...rec }).product_id = products.get(rec.product_id);
    if (Array.isArray(rec.items)) {
      const inner = rec.items.map(fix);
      if (inner.some((x, i) => x !== (rec.items as unknown[])[i])) (out ??= { ...rec }).items = inner;
    }
    if (out) changed = true;
    return out ?? it;
  };
  const nextItems = items.map(fix);
  return (changed ? { ...(payload as Dict), items: nextItems } : payload) as P;
}
