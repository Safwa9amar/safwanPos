import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { queueApiCall } from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { markAllReadCall, markReadCall } from "@/lib/offline/notification-reads";
import { markSending } from "@/lib/offline/outbox";
import { cancelOfflineTicket, cancelPendingCall } from "@/lib/offline/repairs-queue";
import { suggestionStatusCall, weeklyGoalCall } from "@/lib/offline/reports-calls";
import { putSnapshot } from "@/lib/offline/snapshots";
import type { OutboxOp } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`s5-rq-${++n}`);
});
const OP = "11111111-1111-4111-8111-111111111111";
const env = { get db() { return db; }, online: false, staffId: null };

describe("B-I2: the repairs cancel helpers refuse a call that is being sent", () => {
  it("cancelPendingCall answers 'sending' (and keeps the call) once the engine took it", async () => {
    await queueApiCall(env, { method: "POST", path: "/pos/repairs", label: "x", opId: OP });
    await markSending(db, [(await db.outbox.get(OP)) as OutboxOp]);
    expect(await cancelPendingCall(db, OP)).toBe("sending");
    expect(await db.outbox.get(OP)).toBeDefined();
  });
  it("cancelOfflineTicket answers 'sending' and keeps the ticket's page", async () => {
    await putSnapshot(db, `repairs.item.tmp_${OP}`, { id: `tmp_${OP}` }, { minRole: "admin_repair" });
    await queueApiCall(env, { method: "POST", path: "/pos/repairs", label: "x", opId: OP });
    await markSending(db, [(await db.outbox.get(OP)) as OutboxOp]);
    expect(await cancelOfflineTicket(db, `tmp_${OP}`)).toBe("sending");
    expect(await db.snapshots.get(`repairs.item.tmp_${OP}`)).toBeDefined();
    expect(await db.outbox.get(OP)).toBeDefined();
  });
  it("a cancel that wins the race removes the call; the engine then sends nothing", async () => {
    await queueApiCall(env, { method: "POST", path: "/pos/repairs", label: "x", opId: OP });
    expect(await cancelPendingCall(db, OP)).toBe("cancelled");
    const pushed: string[][] = [];
    await new SyncEngine(db, {
      beat: async () => ({ server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { code: 1, name: "T", retired: false } }) as never,
      push: async (b) => (pushed.push(b.ops.map((o) => o.op_id)), { server_now: "", results: [] }),
      pull: async () => ({ server_now: "", cursor: "c", tables: {} }) as never,
    }).syncOnce();
    expect(pushed).toEqual([]);
  });
});

describe("A-I8: the calls the server allow-list accepts, exactly", () => {
  it("PATCH /notifications/:id/read and /notifications/read-all carry no body", () => {
    expect(markReadCall("abc")).toMatchObject({ method: "PATCH", path: "/notifications/abc/read" });
    expect(markReadCall("abc")).not.toHaveProperty("body");
    expect(markAllReadCall()).toMatchObject({ method: "PATCH", path: "/notifications/read-all" });
    expect(markAllReadCall()).not.toHaveProperty("body");
  });
  it("PATCH /merchant/suggestions/:id sends only { status }; PATCH /merchant/stores/:id only { weekly_goal }", () => {
    for (const status of ["new", "applied", "dismissed"] as const) {
      const c = suggestionStatusCall({ id: "s1", status: "new" } as never, status);
      expect(c).toMatchObject({ method: "PATCH", path: "/merchant/suggestions/s1", body: { status } });
      expect(Object.keys(c.body as object)).toEqual(["status"]);
    }
    const g = weeklyGoalCall("store-1", 1234.6);
    expect(g).toMatchObject({ method: "PATCH", path: "/merchant/stores/store-1", body: { weekly_goal: 1235 } });
    expect(Object.keys(g.body as object)).toEqual(["weekly_goal"]);
  });
});
