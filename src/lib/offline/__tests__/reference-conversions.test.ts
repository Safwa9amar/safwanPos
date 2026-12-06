import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { queueApiCall } from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { INVOICE_SNAP_KEY, invoiceBody, invoicePatch } from "@/lib/offline/invoice-profile";
import { NOTIFICATIONS_LIST_KEY, markAllReadCall, markReadCall, notificationKey } from "@/lib/offline/notification-reads";
import { prefetchItems, putSnapshot, readSnapshotView } from "@/lib/offline/snapshots";

const list = () => ({
  notifications: [
    { id: "n1", is_unread: true },
    { id: "n2", is_unread: true },
    { id: "n3", is_unread: false },
  ],
  unread: 2,
  page: 1,
  hasMore: false,
});

describe("/settings/invoice", () => {
  it("builds the PUT /pos/settings body the server action sends, an omitted field meaning clear", () => {
    expect(invoiceBody({ address: "1 Rue", taxId1Label: "NIF" })).toEqual({
      address: "1 Rue",
      email: "",
      website: "",
      tax_id1_label: "NIF",
      tax_id1_value: "",
      tax_id2_label: "",
      tax_id2_value: "",
      invoice_title: "",
      invoice_footer: "",
    });
  });
  it("shows the saved profile at once (empty = null) and the offline save is a queued PUT", async () => {
    const db = new PosLocalDb("ref-invoice");
    await putSnapshot(db, INVOICE_SNAP_KEY, { name: "Shop", address: "Old", email: "a@b.dz" }, { minRole: "admin_repair" });
    const values = { address: "New", email: "" };
    const r = await queueApiCall({ db, online: false, staffId: null }, { method: "PUT", path: "/pos/settings", body: invoiceBody(values), label: { key: "settings.invoice.sync_label" }, optimistic: invoicePatch(values), minRole: "admin_repair" });
    expect(r.status).toBe("queued");
    expect((await readSnapshotView(db, INVOICE_SNAP_KEY, "repair"))!.data).toMatchObject({ name: "Shop", address: "New", email: null });
    expect((await db.outbox.toArray())[0].payload).toMatchObject({ method: "PUT", path: "/pos/settings" });
    db.close();
  });
});

describe("/notifications", () => {
  it("marking one read offline queues PATCH /notifications/<id>/read and updates the list, the counter and the item", async () => {
    const db = new PosLocalDb("ref-notif-1");
    await putSnapshot(db, NOTIFICATIONS_LIST_KEY, list(), { minRole: "admin" });
    await putSnapshot(db, notificationKey("n1"), { id: "n1", is_unread: true }, { minRole: "admin" });
    const direct = vi.fn();
    const r = await queueApiCall({ db, online: false, staffId: null }, { ...markReadCall("n1"), direct });
    expect(r.status).toBe("queued");
    expect(direct).not.toHaveBeenCalled();
    expect((await db.outbox.toArray())[0].payload).toEqual({ method: "PATCH", path: "/notifications/n1/read" });
    const view = (await readSnapshotView<ReturnType<typeof list>>(db, NOTIFICATIONS_LIST_KEY, "manager"))!;
    expect(view.data.unread).toBe(1);
    expect(view.data.notifications.map((n) => n.is_unread)).toEqual([false, true, false]);
    expect((await readSnapshotView<{ is_unread: boolean }>(db, notificationKey("n1"), "manager"))!.data.is_unread).toBe(false);
    db.close();
  });
  it("marking all read offline zeroes the counter and every stored item", async () => {
    const db = new PosLocalDb("ref-notif-2");
    await putSnapshot(db, NOTIFICATIONS_LIST_KEY, list(), { minRole: "admin" });
    await putSnapshot(db, notificationKey("n2"), { id: "n2", is_unread: true }, { minRole: "admin" });
    await queueApiCall({ db, online: false, staffId: null }, markAllReadCall());
    expect((await db.outbox.toArray())[0].payload).toEqual({ method: "PATCH", path: "/notifications/read-all" });
    const view = (await readSnapshotView<ReturnType<typeof list>>(db, NOTIFICATIONS_LIST_KEY, "owner"))!;
    expect(view.data.unread).toBe(0);
    expect(view.data.notifications.every((n) => !n.is_unread)).toBe(true);
    expect((await readSnapshotView<{ is_unread: boolean }>(db, notificationKey("n2"), "owner"))!.data.is_unread).toBe(false);
    db.close();
  });
  it("online, the same server action as before runs and the stored list is updated without a refetch", async () => {
    const db = new PosLocalDb("ref-notif-3");
    await putSnapshot(db, NOTIFICATIONS_LIST_KEY, list(), { minRole: "admin" });
    const direct = vi.fn(async () => ({ ok: true as const }));
    const r = await queueApiCall({ db, online: true, staffId: null }, { ...markReadCall("n2"), direct });
    expect(r.status).toBe("done");
    expect(direct).toHaveBeenCalledTimes(1);
    expect(await db.outbox.count()).toBe(0);
    const view = (await readSnapshotView<ReturnType<typeof list>>(db, NOTIFICATIONS_LIST_KEY, "owner"))!;
    expect(view.data.unread).toBe(1);
    expect(view.stale).toBe(false);
    db.close();
  });
  it("a cashier never reads the notification snapshots, and opening an item needs no request once the list prefetched it", async () => {
    const db = new PosLocalDb("ref-notif-4");
    const page = list();
    await putSnapshot(db, NOTIFICATIONS_LIST_KEY, page, { minRole: "admin" });
    expect(await prefetchItems(db, page.notifications.map((n) => ({ key: notificationKey(n.id), data: n })), { minRole: "admin" })).toBe(3);
    expect(await readSnapshotView(db, notificationKey("n3"), "cashier")).toBeNull();
    expect((await readSnapshotView<{ id: string }>(db, notificationKey("n3"), "manager"))!.data.id).toBe("n3");
    db.close();
  });
});
