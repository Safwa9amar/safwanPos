import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb, getDeviceId, getMeta, setMeta } from "@/lib/offline/db";

describe("local db", () => {
  it("keeps one database per store", async () => {
    const a = new PosLocalDb("store-a");
    const b = new PosLocalDb("store-b");
    await setMeta(a, "cursor", "2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(a, "cursor")).toBe("2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(b, "cursor")).toBeUndefined();
    a.close();
    b.close();
  });

  it("creates the device id once and keeps it", async () => {
    const db = new PosLocalDb("store-c");
    const first = await getDeviceId(db);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getDeviceId(db)).toBe(first);
    db.close();
    const reopened = new PosLocalDb("store-c");
    expect(await getDeviceId(reopened)).toBe(first);
    reopened.close();
  });
});
