import { getDeviceId, getMeta, type PosLocalDb } from "@/lib/offline/db";
import { capNeeds } from "@/lib/offline/op-links";
import { buildRescueFile, type RescueFile } from "@/lib/offline/rescue-format";
import type { SyncDevice, WireOp } from "@/lib/offline/types";

/** The rescue file of this till: every operation still waiting, as it would go on the wire. */
export async function buildLocalRescue(db: PosLocalDb, now: Date = new Date()): Promise<RescueFile> {
  const [deviceId, device, skew, waiting] = await Promise.all([
    getDeviceId(db),
    getMeta<SyncDevice>(db, "device"),
    getMeta<number>(db, "clockSkewMs"),
    db.outbox.where("status").equals("pending").sortBy("seq"),
  ]);
  const ops: WireOp[] = waiting.map((o) => ({ op_id: o.opId, seq: o.seq, kind: o.kind, occurred_at: o.occurredAt, payload: o.payload, staff_id: o.staffId ?? null, attempts: o.attempts, needs: capNeeds(o.needs ?? []) }));
  return buildRescueFile({ deviceId, storeId: db.storeId, ops, clockSkewMs: skew ?? null, now, deviceCode: device?.code ?? null, deviceName: device?.name ?? null });
}
