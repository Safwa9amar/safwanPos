import type { PosLocalDb } from "@/lib/offline/db";
import { fxKey, type Fx } from "@/lib/offline/effects";
import type { AliasRow } from "@/lib/offline/stock-types";

/**
 * A customer made on this till was merged by the server into an existing one (same phone / email / name):
 * the server answers `customer.create` with the surviving `customer_id`, or sends an alias in a pull.
 * Everything on this PC that points at the till's own id moves to the survivor: the payments already
 * shown, the till's own sales, and the waiting operations (payload and saved effect). The till's own row
 * goes; the survivor's row comes from the pull. The caller re-applies the waiting operations onto the
 * survivor (see `engine.ts`): this module never moves a balance.
 */
export const customerAliasKey = (id: string) => `alias:customer:${id}`;

type Dict = Record<string, unknown>;

/** Moves one id to another. Returns the survivor's id, or null when nothing changed. */
async function mergeOne(db: PosLocalDb, from: string, to: string): Promise<string | null> {
  if (!from || !to || from === to) return null;
  await db.meta.put({ key: customerAliasKey(from), value: to });
  await db.customers.delete(from);
  await db.customerPayments.where("customer_id").equals(from).modify({ customer_id: to });
  await db.sales.where("customerId").equals(from).modify({ customerId: to });
  for (const op of await db.outbox.where("status").equals("pending").toArray()) {
    const p = op.payload as Dict | null;
    if (p && typeof p === "object" && p.customer_id === from) await db.outbox.update(op.opId, { payload: { ...p, customer_id: to } });
    const fx = (await db.meta.get(fxKey(op.opId)))?.value as Fx | undefined;
    if (!fx) continue;
    const row = fx.row && fx.row.customer_id === from ? { ...fx.row, customer_id: to } : fx.row;
    const payments = fx.payments?.map((x) => (x.customer_id === from ? { ...x, customer_id: to } : x));
    if (row !== fx.row || payments !== fx.payments) await db.meta.put({ key: fxKey(op.opId), value: { ...fx, ...(row ? { row } : {}), ...(payments ? { payments } : {}) } });
  }
  return to;
}

/** `aliases`: till id -> survivor. Returns the survivors' ids. */
export async function mergeCustomers(db: PosLocalDb, aliases: { id: string; server_id: string }[]): Promise<string[]> {
  const out: string[] = [];
  await db.transaction("rw", db.tables, async () => {
    for (const a of aliases) {
      const to = await mergeOne(db, a.id, a.server_id);
      if (to) out.push(to);
    }
  });
  return out;
}

/** The customer aliases a pull brought. */
export const customerAliases = (rows: AliasRow[]) => rows.filter((r) => r.entity === "customer").map((r) => ({ id: r.id, server_id: r.server_id }));

/** The survivor of a customer this till made and the server merged (null = not merged). */
export async function customerAliasOf(db: PosLocalDb, id: string): Promise<string | null> {
  return ((await db.meta.get(customerAliasKey(id)))?.value as string | undefined) ?? null;
}
