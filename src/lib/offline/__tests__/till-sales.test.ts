import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { markRefusedSeen, saleSyncState, unseenRefusedCount } from "@/lib/offline/till-sales";

describe("saleSyncState", () => {
  const op = (kind: string, status: string, error: string | null = null) => ({ kind, status, error }) as never;
  it("follows the sale's own operation", () => {
    expect(saleSyncState(op("sale.create", "pending"), [])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [])).toEqual({ state: "sent", note: null });
    expect(saleSyncState(op("sale.create", "review"), [])).toEqual({ state: "review", note: null });
    expect(saleSyncState(op("sale.create", "rejected", "No."), [])).toEqual({ state: "refused", note: "No." });
  });
  it("is waiting again while its cancel has not gone, and refused if the cancel was refused", () => {
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "pending")])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "rejected", "Sale not found.")])).toEqual({ state: "refused", note: "Sale not found." });
  });
  it("is sent when its record was already cleaned out of the queue", () => {
    expect(saleSyncState(undefined, [])).toEqual({ state: "sent", note: null });
  });
});

describe("refused operations seen / unseen", () => {
  it("counts refused operations until they are marked seen", async () => {
    const db = new PosLocalDb("refused-seen");
    await db.outbox.put({ opId: "a", seq: 1, kind: "sale.create", payload: {}, occurredAt: "x", status: "rejected", attempts: 0, error: "e", code: "c", result: null, syncedAt: "2026-12-06T10:00:00.000Z", staffId: null });
    expect(await unseenRefusedCount(db)).toBe(1);
    await markRefusedSeen(db, new Date("2026-12-06T10:05:00.000Z"));
    expect(await unseenRefusedCount(db)).toBe(0);
  });
});
