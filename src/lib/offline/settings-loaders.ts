import { getReviewItems, type ReviewItem } from "@/app/settings/sync/review/actions";
import { getCompanyProfile } from "@/app/settings/invoice/actions";
import { getOfflineSettings } from "@/app/settings/offline/actions";
import { getTillSettings } from "@/app/settings/till/actions";
import { getProfile } from "@/app/settings/profile/actions";
import { getStaff } from "@/app/settings/users/actions";
import { listNotificationPage } from "@/app/notifications/actions";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import type { TillSettings } from "@/lib/till-settings";
import type { OfflineSettings } from "@/lib/offline/offline-limits";
import { staffToStored, type StoredStaff } from "@/lib/offline/staff-snapshot";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";

/**
 * The fetchers of the settings pages, shared by the page (`useSnapshot`) and the background warm-up (`warm/settings.ts`), so both store
 * EXACTLY the same shape under the same key. Each throws on failure (`useSnapshot` needs that); `code` reaches `isNetworkError`.
 */

/** The snapshot key of the sync review page (open items). */
export const REVIEW_ISSUES_KEY = "sync.issues.open";

export const loadInvoiceProfile = async (): Promise<CompanyProfile> => ensureOk(await getCompanyProfile()).profile;

export async function loadTillSettings(): Promise<TillSettings> {
  const res = await getTillSettings();
  if (!res.settings) throw new SnapshotFetchError(res.error || "Could not load the till settings.", res.code);
  return res.settings;
}

export async function loadOfflineSettings(): Promise<OfflineSettings> {
  const res = await getOfflineSettings();
  if (!res.settings) throw new SnapshotFetchError(res.error || "Could not load the offline settings.", res.code);
  return res.settings;
}

export const loadStaff = async (): Promise<StoredStaff[]> => staffToStored(ensureOk(await getStaff()).staff);

export async function loadReviewItems(): Promise<ReviewItem[]> {
  const res = await getReviewItems();
  if (!res.items) throw new SnapshotFetchError(res.error ?? "failed", res.code);
  return res.items;
}

export const loadOwnerProfile = async () => ensureOk(await getProfile()).user;

export const loadNotificationsPage1 = async () => ensureOk(await listNotificationPage(1));
