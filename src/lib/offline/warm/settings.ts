import { REVIEW_ISSUES_KEY, loadInvoiceProfile, loadNotificationsPage1, loadOfflineSettings, loadOwnerProfile, loadReviewItems, loadStaff, loadTillSettings } from "@/lib/offline/settings-loaders";
import { PROFILE_SNAP_KEY } from "@/lib/offline/account-snapshots";
import { INVOICE_SNAP_KEY } from "@/lib/offline/invoice-profile";
import { NOTIFICATIONS_LIST_KEY, notificationKey } from "@/lib/offline/notification-reads";
import { OFFLINE_HOURS_SNAP_KEY } from "@/lib/offline/offline-hours-call";
import { TILL_SNAP_KEY } from "@/lib/offline/till-settings-call";
import { STAFF_SNAP_KEY } from "@/lib/offline/staff-snapshot";
import type { NotificationPage } from "@/app/notifications/actions";
import type { WarmerList } from "@/lib/offline/warm/types";

/** Settings area (`/settings/*`, `/account`, `/notifications`): the default view of every page that has a snapshot. */
export const settingsWarmers: WarmerList = () => [
  { key: INVOICE_SNAP_KEY, minRole: "perm:any:settings,repairs", fetch: loadInvoiceProfile },
  { key: OFFLINE_HOURS_SNAP_KEY, minRole: "perm:settings", fetch: loadOfflineSettings },
  { key: TILL_SNAP_KEY, minRole: "perm:settings", fetch: loadTillSettings },
  { key: STAFF_SNAP_KEY, minRole: "perm:staff_manage", fetch: loadStaff },
  { key: REVIEW_ISSUES_KEY, minRole: "perm:settings", fetch: loadReviewItems },
  { key: PROFILE_SNAP_KEY, minRole: "owner", fetch: loadOwnerProfile },
  {
    key: NOTIFICATIONS_LIST_KEY,
    minRole: "perm:online_manage",
    fetch: loadNotificationsPage1,
    // Every row is a whole notification: each is stored as its own detail snapshot, no extra request (same as the page).
    prefetch: (page) => (page as NotificationPage).notifications.map((n) => ({ key: notificationKey(n.id), data: n })),
  },
];
