import type { PosLocalDb } from "@/lib/offline/db";

/** Ids of the invoices whose `invoice.create` has not been settled by the server yet (so they show "waiting to sync"). */
export async function pendingInvoiceIds(db: PosLocalDb): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const op of await db.outbox.where("status").equals("pending").toArray()) {
    if (op.kind !== "invoice.create" && op.kind !== "invoice.update") continue;
    const id = (op.payload as { invoice_id?: string } | null)?.invoice_id;
    if (id) ids.add(id);
  }
  return ids;
}
