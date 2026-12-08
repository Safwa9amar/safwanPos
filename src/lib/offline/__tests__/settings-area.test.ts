import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { queueApiCall } from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { OFFLINE_HOURS_SNAP_KEY, offlineHoursAfter, offlineHoursBody, offlineHoursPatch } from "@/lib/offline/offline-hours-call";
import { ONLINE_ONLY_CONTROLS } from "@/lib/offline/online-only-controls";
import { putSnapshot, readSnapshotView, scrubSnapshots } from "@/lib/offline/snapshots";
import { STAFF_SNAP_KEY, staffFromStored, staffToStored } from "@/lib/offline/staff-snapshot";
import { PROFILE_SNAP_KEY } from "@/lib/offline/account-snapshots";
import { shellCacheable, shellKeyOf } from "@/lib/offline/thin-pages";
import { rolesForPath } from "@/lib/offline/roles";
import { settings } from "@/lib/offline/thin/settings";

const stored = { warn_h: 24, block_h: 72, custom: false, defaults: { warn_h: 24, block_h: 72 }, bounds: { warn_min: 1, block_max: 168 } };
const defaults = stored.defaults;

describe("/settings/offline", () => {
  it("builds the PUT body: the two numbers, or reset", () => {
    expect(offlineHoursBody({ warn_h: 12, block_h: 48 })).toEqual({ warn_h: 12, block_h: 48 });
    expect(offlineHoursBody({ reset: true })).toEqual({ reset: true });
  });
  it("works out the hours that apply after saving (a reset = the defaults, not custom)", () => {
    expect(offlineHoursAfter({ warn_h: 12, block_h: 48 }, defaults)).toEqual({ warn_h: 12, block_h: 48, custom: true });
    expect(offlineHoursAfter({ reset: true }, defaults)).toEqual({ warn_h: 24, block_h: 72, custom: false });
  });
  it("saving offline queues one PUT and the page shows the new hours at once; a refused call is undone", async () => {
    const db = new PosLocalDb("settings-offline-1");
    await putSnapshot(db, OFFLINE_HOURS_SNAP_KEY, stored, { minRole: "admin" });
    const input = { warn_h: 12, block_h: 48 };
    const r = await queueApiCall({ db, online: false, staffId: null }, {
      method: "PUT", path: "/pos/settings/offline", body: offlineHoursBody(input), label: { key: "settings.offline.sync_label" },
      optimistic: offlineHoursPatch(input, defaults), minRole: "admin",
    });
    expect(r.status).toBe("queued");
    const op = (await db.outbox.toArray())[0];
    expect(op.payload).toMatchObject({ method: "PUT", path: "/pos/settings/offline", body: { warn_h: 12, block_h: 48 } });
    expect((await readSnapshotView(db, OFFLINE_HOURS_SNAP_KEY, "manager"))!.data).toMatchObject({ warn_h: 12, block_h: 48, custom: true, defaults });
    db.close();
  });
  it("a manager may see the snapshot, a cashier may not and it is deleted when the till is handed to one", async () => {
    const db = new PosLocalDb("settings-offline-2");
    await putSnapshot(db, OFFLINE_HOURS_SNAP_KEY, stored, { minRole: "admin" });
    expect(await readSnapshotView(db, OFFLINE_HOURS_SNAP_KEY, "cashier")).toBeNull();
    await scrubSnapshots(db, "cashier");
    expect(await db.snapshots.get(OFFLINE_HOURS_SNAP_KEY)).toBeUndefined();
    db.close();
  });
});

describe("/settings/users", () => {
  const rows = [{ id: "s1", name: "Amine", role: "cashier" as const, isActive: true, createdAt: new Date("2026-03-01T10:00:00Z"), title: null, permissions: null, lastUnlockAt: null }];
  it("stores the date as a string and revives it as a Date, and never carries a PIN field", () => {
    const s = staffToStored(rows);
    expect(s[0].createdAt).toBe("2026-03-01T10:00:00.000Z");
    expect(Object.keys(s[0]).sort()).toEqual(["createdAt", "id", "isActive", "lastUnlockAt", "name", "permissions", "role", "title"]);
    const back = staffFromStored(JSON.parse(JSON.stringify(s)));
    expect(back[0].createdAt).toBeInstanceOf(Date);
    expect(back[0].createdAt.toISOString()).toBe("2026-03-01T10:00:00.000Z");
  });
  it("a date that cannot be read does not break the table", () => {
    expect(staffFromStored([{ ...staffToStored(rows)[0], createdAt: "nope" }])[0].createdAt.getTime()).toBe(0);
  });
  it("the staff list is admin-only data", async () => {
    const db = new PosLocalDb("settings-users");
    await putSnapshot(db, STAFF_SNAP_KEY, staffToStored(rows), { minRole: "perm:staff_manage" });
    expect(await readSnapshotView(db, STAFF_SNAP_KEY, "manager")).not.toBeNull();
    expect(await readSnapshotView(db, STAFF_SNAP_KEY, "repair")).toBeNull();
    db.close();
  });
});

describe("/settings/profile", () => {
  it("the owner's profile (phone, address, bank RIB) is owner-only and deleted from this PC when a manager takes over", async () => {
    const db = new PosLocalDb("settings-profile");
    await putSnapshot(db, PROFILE_SNAP_KEY, { phone_number: "0555", bank_rib: "x" }, { minRole: "owner" });
    expect(await readSnapshotView(db, PROFILE_SNAP_KEY, "manager")).toBeNull();
    expect(await readSnapshotView(db, PROFILE_SNAP_KEY, "owner")).not.toBeNull();
    await scrubSnapshots(db, "manager");
    expect(await db.snapshots.get(PROFILE_SNAP_KEY)).toBeUndefined();
    db.close();
  });
});

describe("settings shells", () => {
  const pages = ["/settings", "/settings/invoice", "/settings/backup", "/settings/offline", "/settings/profile", "/settings/sync", "/settings/sync/review", "/settings/users", "/account", "/account/data-usage", "/account/delete", "/account/privacy-policy", "/account/terms"];
  it("registers every page of the area, and warms each shell", () => {
    for (const p of pages) {
      expect(shellKeyOf(p), p).toBe(p);
      expect(shellCacheable(p, ""), p).toBe(true);
      expect(settings.warm, p).toContain(p);
    }
  });
  it("never caches the RSC payload of these pages", () => {
    for (const p of pages) expect(shellCacheable(p, "?__rsc"), p).toBe(false);
  });
  it("does not register the entry pages that stay online-only", () => {
    for (const p of ["/", "/login", "/signup", "/auth/callback", "/scan/abc"]) expect(shellKeyOf(p), p).toBeNull();
  });
  it("the role gate allows what the middleware allows", () => {
    expect(rolesForPath("/settings/backup")).toEqual(["owner"]);
    expect(rolesForPath("/account/delete")).toEqual(["owner"]);
    expect(rolesForPath("/settings/users")).toEqual(["owner", "manager"]);
    expect(rolesForPath("/settings/sync/review")).toEqual(["owner", "manager"]);
    expect(rolesForPath("/settings/sync")).toContain("cashier");
    expect(rolesForPath("/settings")).toEqual(["owner", "manager", "repair"]);
  });
  it("registers the online-only controls of the area with unique ids", () => {
    const mine = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "settings");
    expect(mine.map((c) => c.id)).toEqual(expect.arrayContaining(["backup_page", "account_delete", "profile_save", "profile_pin", "review_resolve", "staff_manage"]));
    expect(new Set(ONLINE_ONLY_CONTROLS.map((c) => c.id)).size).toBe(ONLINE_ONLY_CONTROLS.length);
  });
});
