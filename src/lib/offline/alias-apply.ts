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
