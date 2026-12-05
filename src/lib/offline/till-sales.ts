import type { PosLocalDb } from "@/lib/offline/db";
import type { LocalSale, OutboxOp } from "@/lib/offline/types";

export type SaleSyncState = "waiting" | "sent" | "review" | "refused";

/** Where a till sale stands with the server, from its own operation and any cancel queued for it. */
export function saleSyncState(create: OutboxOp | undefined, cancels: OutboxOp[]): { state: SaleSyncState; note: string | null } {
  const refusedCancel = cancels.find((c) => c.status === "rejected");
  if (refusedCancel) return { state: "refused", note: refusedCancel.error };
  if (cancels.some((c) => c.status === "pending")) return { state: "waiting", note: null };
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
