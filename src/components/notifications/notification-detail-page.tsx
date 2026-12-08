"use client";

import { Loader2 } from "lucide-react";

import { getNotificationDetail } from "@/app/notifications/actions";
import { NotificationDetail } from "@/components/notifications/notification-detail";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { useRouteId } from "@/hooks/use-route-id";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiNotification } from "@/lib/blink/types/store";
import { notificationKey } from "@/lib/offline/notification-reads";
import { ensureOk } from "@/lib/offline/snapshots";

/** Reference conversion (item page): the id comes from the URL (`useRouteId`), the notification from its snapshot (prefetched by the list). */
export function NotificationDetailPage() {
  const id = useRouteId("/notifications");
  const snap = useSnapshot<ApiNotification>(id ? notificationKey(id) : null, async () => ensureOk(await getNotificationDetail(id!)).notification, { minRole: "perm:online_manage" });

  if (snap.loading || !id) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!snap.data && snap.notSaved && !snap.error) return <div className="mx-auto w-full max-w-2xl p-4 md:p-6"><NotSavedYet onRetry={() => void snap.refresh()} /></div>;
  return (
    <>
      {snap.data && <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-2xl" />}
      <NotificationDetail notification={snap.data} initialError={snap.error} />
    </>
  );
}
