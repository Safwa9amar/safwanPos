import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { enqueue, applyResults } from "@/lib/offline/outbox";
import { parseRescueFile } from "@/lib/offline/rescue-format";
import { buildLocalRescue } from "@/lib/offline/rescue-local";

describe("buildLocalRescue", () => {
  it("holds only the waiting operations, in order, and survives its own parser", async () => {
    const db = new PosLocalDb("rescue-local-1");
    await setMeta(db, "device", { id: "d", code: 3, name: "Counter", retired: false });
    await setMeta(db, "clockSkewMs", -5000);
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    await enqueue(db, { kind: "sync.ping", payload: 2 });
    await applyResults(db, [{ op_id: a.opId, status: "applied", duplicate: false }]);
    const file = await buildLocalRescue(db, new Date("2026-12-10T10:00:00.000Z"));
    expect(file).toMatchObject({ store_id: "rescue-local-1", device_code: 3, device_name: "Counter", clock_skew_ms: -5000, ops_count: 1 });
    expect(file.ops.map((o) => o.payload)).toEqual([2]);
    expect(parseRescueFile(JSON.stringify(file)).ok).toBe(true);
  });
});

describe("buildLocalRescue needs", () => {
  it("keeps each operation's needs so the server can refuse dependents together", async () => {
    const db = new PosLocalDb("rescue-local-2");
    const make = await enqueue(db, { kind: "product.create", payload: { product_id: "p1" } });
    await enqueue(db, { kind: "product.update", payload: { product_id: "p1" } });
    const file = await buildLocalRescue(db, new Date("2026-12-10T10:00:00.000Z"));
    expect(file.ops.map((o) => o.needs)).toEqual([[], [make.opId]]);
  });
});

