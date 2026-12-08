import type { QueueApiCallInput } from "@/lib/offline/api-call";
import { snapKey } from "@/lib/offline/snapshots";

/**
 * Reference conversion `/notifications`: the snapshot keys and the "mark read" calls with their optimistic patches.
 * Snapshot shapes: `notifications.list` = `NotificationPage` (first page), `notifications.item.<id>` = one `ApiNotification`.
 * The Blink API paths are `PATCH /notifications/{id}/read` and `PATCH /notifications/read-all` (NOT under `/pos/`: the server's
 * `api.call` allow-list must include them, otherwise a queued read is refused with `api_call_not_allowed`).
 */
export const NOTIFICATIONS_LIST_KEY = "notifications.list";
export const notificationKey = (id: string) => snapKey("notifications.item", id);

type ReadCall = Pick<QueueApiCallInput, "method" | "path" | "label" | "optimistic" | "invalidates" | "invalidatesWhenQueued" | "minRole">;

export const markReadCall = (id: string): ReadCall => ({
  method: "PATCH",
  path: `/notifications/${id}/read`,
  label: { key: "notifications.sync.read" },
  optimistic: [
    { key: NOTIFICATIONS_LIST_KEY, at: "notifications", op: "update", id, fields: { is_unread: false } },
    { key: NOTIFICATIONS_LIST_KEY, op: "inc", field: "unread", by: -1, min: 0 },
    { key: notificationKey(id), op: "merge", fields: { is_unread: false } },
  ],
  // Online (direct) the patches are already the new truth. A QUEUED read refetches the list once it settled: a fetch that landed between
  // "Blink applied it" and "settled" already has the new count, and the baked `inc` would take one off again (badge off by one).
  invalidates: [],
  invalidatesWhenQueued: [NOTIFICATIONS_LIST_KEY],
  minRole: "perm:online_manage",
});

export const markAllReadCall = (): ReadCall => ({
  method: "PATCH",
  path: "/notifications/read-all",
  label: { key: "notifications.sync.read_all" },
  optimistic: [
    { key: NOTIFICATIONS_LIST_KEY, at: "notifications", op: "updateAll", where: { is_unread: true }, fields: { is_unread: false } },
    { key: NOTIFICATIONS_LIST_KEY, op: "merge", fields: { unread: 0 } },
    { key: "notifications.item.*", op: "merge", fields: { is_unread: false } },
  ],
  invalidates: [],
  invalidatesWhenQueued: [NOTIFICATIONS_LIST_KEY],
  minRole: "perm:online_manage",
});
