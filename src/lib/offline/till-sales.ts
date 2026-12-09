import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import type { LocalSale, OutboxOp } from "@/lib/offline/types";

export type SaleSyncState = "waiting" | "sent" | "review" | "refused";

/** Where a till sale stands with the server, from its own operation and any cancel queued for it. */
export function saleSyncState(create: OutboxOp | undefined, cancels: OutboxOp[]): { state: SaleSyncState; note: string | null } {
  // A new cancel sent after a refused one takes over.
  if (cancels.some((c) => c.status === "pending")) return { state: "waiting", note: null };
  const refusedCancel = cancels.find((c) => c.status === "rejected");
  if (refusedCancel) return { state: "refused", note: refusedCancel.error };
  // Applied operations are pruned from the queue after a while: no record means it went long ago.
  if (!create || create.status === "applied") return { state: "sent", note: null };
  if (create.status === "pending") return { state: "waiting", note: null };
  if (create.status === "review") return { state: "review", note: null };
  return { state: "refused", note: create.error };
}

export interface TillSaleRow {
  sale: LocalSale;
  state: SaleSyncState;
  note: string | null;
}

/** The newest sales made on this till, each with its sync state. */
export async function recentTillSales(db: PosLocalDb, limit = 50): Promise<TillSaleRow[]> {
  const sales = await db.sales.orderBy("saleDate").reverse().limit(limit).toArray();
  // `outbox` has no index on `kind`: scan it (the queue is small).
  const cancels = await db.outbox.filter((o) => o.kind === "sale.cancel").toArray();
  return Promise.all(
    sales.map(async (sale) => {
      const mine = cancels.filter((c) => (c.payload as { sale_id?: string } | null)?.sale_id === sale.id);
      return { sale, ...saleSyncState(await db.outbox.get(sale.id), mine) };
    })
  );
}

const SALE_KEEP_DAYS = 90;

/** Local sales older than 90 days whose operations are no longer waiting are dropped (the server has them). */
export async function pruneSales(db: PosLocalDb, now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - SALE_KEEP_DAYS * 86_400_000);
  const old = await db.sales.where("saleDate").below(cutoff).primaryKeys();
  if (!old.length) return;
  const pendingFor = new Set<string>();
  for (const op of await db.outbox.where("status").equals("pending").toArray()) {
    pendingFor.add(op.opId);
    const id = (op.payload as { sale_id?: string } | null)?.sale_id;
    if (id) pendingFor.add(id);
  }
  // A sale with an invoice keeps its lines here: the invoice is printed from them.
  for (const inv of await db.invoices.toArray()) pendingFor.add(inv.sale_id);
  const drop = old.filter((id) => !pendingFor.has(id));
  if (drop.length) await db.sales.bulkDelete(drop);
}

/** Refused operations the cashier has not looked at yet (the header shows a problem until they are seen). */
export async function unseenRefusedCount(db: PosLocalDb): Promise<number> {
  const seen = (await getMeta<string>(db, "refusedSeenAt")) ?? "";
  return db.outbox.where("status").equals("rejected").filter((o) => (o.syncedAt ?? "") > seen).count();
}

export async function markRefusedSeen(db: PosLocalDb, now: Date = new Date()): Promise<void> {
  await setMeta(db, "refusedSeenAt", now.toISOString());
}
