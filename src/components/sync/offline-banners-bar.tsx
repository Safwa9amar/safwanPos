"use client";

import { OfflineBanners } from "@/components/sync/offline-banners";
import { useSync } from "@/context/sync-context";
import { useRescue } from "@/hooks/use-rescue";

/** The offline banners wired to the sync context; mounted under the header. */
export function OfflineBannersBar() {
  const { offline, state, trySync, trying, stillOffline } = useSync();
  const { download, rescuing } = useRescue();
  return <OfflineBanners view={offline} pending={state.pending} trying={trying} stillOffline={stillOffline} onTrySync={() => void trySync()} onDownloadRescue={() => void download()} rescuing={rescuing} />;
}
