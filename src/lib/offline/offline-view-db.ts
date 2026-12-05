import { getMeta, type PosLocalDb } from "@/lib/offline/db";
import { offlineView, type OfflineView } from "@/lib/offline/offline-state";
import { pendingCount } from "@/lib/offline/outbox";
import type { SyncLimits } from "@/lib/offline/types";

/** The offline view of a till from its own stored times: what the banners, the pill and the till screen show. */
export async function loadOfflineView(db: PosLocalDb, online: boolean, now: Date = new Date()): Promise<OfflineView> {
  const [lastSyncAt, clockSeenAt, limits, pending] = await Promise.all([
    getMeta<string>(db, "lastSyncAt"),
    getMeta<string>(db, "clockSeenAt"),
    getMeta<SyncLimits>(db, "limits"),
    pendingCount(db),
  ]);
  return offlineView({ lastSyncAt: lastSyncAt ?? null, clockSeenAt: clockSeenAt ?? null, limits: limits ?? null, now, pending, online });
}
