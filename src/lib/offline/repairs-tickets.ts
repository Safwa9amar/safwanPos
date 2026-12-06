import { isTempId, queueApiCall, type ApiCallEnv, type QueueApiCallInput, type QueueApiCallResult } from "@/lib/offline/api-call";
import type { PosLocalDb } from "@/lib/offline/db";
import { fxKey, type Fx } from "@/lib/offline/effects";
import { API_CALL_KIND, type ApiCallPayload } from "@/lib/offline/snapshot-types";
import { opIdOfTemp } from "@/lib/offline/repairs-data";
import type { OutboxOp } from "@/lib/offline/types";

/**
 * Helpers of the repairs writes that look at the queue as a whole (kept apart from `repairs-queue.ts`):
 *  - which waiting changes a ticket's collection must come after,
 *  - which waiting change a ticket made for a customer made on this till must come after,
 *  - whether a ticket made offline was refused when it reached Blink (so the page shows it as refused and takes no more actions),
 *  - which tickets have changes waiting (the list recomputes their rows from the ticket's own saved copy).
 */

const isRepairPath = (p: string) => p === "/pos/repairs" || p.startsWith("/pos/repairs/");

const waitingRepairOps = (db: PosLocalDb): Promise<OutboxOp[]> =>
  db.outbox
    .where("kind")
    .equals(API_CALL_KIND)
    .filter((o) => o.status === "pending" && isRepairPath((o.payload as ApiCallPayload).path))
    .sortBy("seq");

/**
 * Every waiting repairs change that belongs to this ticket: the call that creates it (when it exists only on this till), and any
 * waiting call that names it (its path or body: status, edit, note, part, deposit, warranty, a purchase line fitted to it...) or that
 * removes one of its parts (`DELETE /pos/repairs/parts/<id>`). Op ids, oldest first.
 */
export async function earlierOpsOfTicket(db: PosLocalDb, ticketId: string, partIds: string[] = []): Promise<string[]> {
  const created = isTempId(ticketId) ? opIdOfTemp(ticketId) : null;
  const needles = [ticketId, ...(created ? [`{{op:${created}:`] : [])];
  const parts = new Set(partIds);
  const out: string[] = [];
  for (const o of await waitingRepairOps(db)) {
    const payload = o.payload as ApiCallPayload;
    const text = JSON.stringify([payload.path, payload.body ?? null]);
    const partDelete = payload.method === "DELETE" && payload.path.startsWith("/pos/repairs/parts/") && parts.has(payload.path.slice("/pos/repairs/parts/".length));
    if (o.opId === created || partDelete || needles.some((n) => text.includes(n))) out.push(o.opId);
  }
  return out;
}

/** The waiting `customer.create` for a customer made on this till (a ticket for them must come after it), or null. */
export async function customerCreateOpOf(db: PosLocalDb, customerId: string): Promise<string | null> {
  const ops = await db.outbox
    .where("kind")
    .equals("customer.create")
    .filter((o) => o.status === "pending" && (o.payload as { customer_id?: string }).customer_id === customerId)
    .toArray();
  return ops[0]?.opId ?? null;
}

/** Add waiting operations to what a just-queued operation needs (so a refused predecessor refuses it too, never replays it alone). */
export async function addNeeds(db: PosLocalDb, opId: string, ids: string[]): Promise<void> {
  const wanted = ids.filter((id) => id !== opId);
  if (!wanted.length) return;
  await db.transaction("rw", db.outbox, async () => {
    const op = await db.outbox.get(opId);
    if (!op || op.status !== "pending") return;
    await db.outbox.update(opId, { needs: [...new Set([...(op.needs ?? []), ...wanted])] });
  });
}

/**
 * `queueApiCall`, then the extra `needs`. The call is queued WITHOUT asking the engine to send (no `syncNow` in the env), the needs
 * are added, and only then is the engine woken: the call is never sent without them.
 * Online with nothing waiting it still runs `direct` exactly as before (then `needs` is empty by definition).
 */
export async function queueWithNeeds(env: ApiCallEnv, input: QueueApiCallInput, needs: string[]): Promise<QueueApiCallResult> {
  const res = await queueApiCall({ ...env, syncNow: undefined }, input);
  if (res.status === "queued") {
    if (env.db) await addNeeds(env.db, res.opId, needs);
    env.syncNow?.();
  }
  return res;
}

/** The refused `api.call` that was to create a ticket made on this till (its id is the one inside the temp id), or null. */
export async function refusedCreateOf(db: PosLocalDb, ticketId: string): Promise<OutboxOp | null> {
  if (!isTempId(ticketId)) return null;
  const op = await db.outbox.get(opIdOfTemp(ticketId));
  return op && op.kind === API_CALL_KIND && op.status === "rejected" ? op : null;
}

/**
 * Refused changes about a ticket (rejected `api.call`s that name it), newest first: what the ticket page shows as "not saved to
 * Blink" with the reason. Includes the refused creation of a ticket made on this till.
 */
export async function refusedOpsOfTicket(db: PosLocalDb, ticketId: string): Promise<OutboxOp[]> {
  const created = isTempId(ticketId) ? opIdOfTemp(ticketId) : null;
  const rejected = await db.outbox
    .where("kind")
    .equals(API_CALL_KIND)
    .filter((o) => o.status === "rejected" && isRepairPath((o.payload as ApiCallPayload).path))
    .toArray();
  return rejected
    .filter((o) => o.opId === created || JSON.stringify([(o.payload as ApiCallPayload).path, (o.payload as ApiCallPayload).body ?? null]).includes(ticketId) || (created !== null && JSON.stringify(o.payload).includes(`{{op:${created}:`)))
    .sort((a, b) => b.seq - a.seq);
}

/** Ids of the tickets that have a waiting change (read from the snapshot keys each waiting change patches). */
export async function ticketsWithWaitingChanges(db: PosLocalDb): Promise<string[]> {
  const ids = new Set<string>();
  for (const o of await waitingRepairOps(db)) {
    const fx = (await db.meta.get(fxKey(o.opId)))?.value as Fx | undefined;
    for (const p of fx?.snap?.patches ?? []) {
      const m = /^repairs\.item\.(.+)$/.exec(p.key);
      if (m) ids.add(m[1]);
    }
  }
  return [...ids];
}
