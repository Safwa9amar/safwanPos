import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { loadOfflineView } from "@/lib/offline/offline-view-db";

describe("loadOfflineView", () => {
  it("reads the stored times and limits", async () => {
    const db = new PosLocalDb("view-1");
    await setMeta(db, "lastSyncAt", "2026-12-01T00:00:00.000Z");
    await setMeta(db, "limits", { warn_h: 6, block_h: 24 });
    expect((await loadOfflineView(db, false, new Date("2026-12-01T07:00:00.000Z"))).phase).toBe("warning");
    expect((await loadOfflineView(db, false, new Date("2026-12-02T00:00:00.000Z"))).phase).toBe("blocked");
  });
  it("is idle for a till that never synced", async () => {
    const view = await loadOfflineView(new PosLocalDb("view-2"), false, new Date());
    expect(view).toMatchObject({ phase: "offline", blocksInMs: null });
  });
});
