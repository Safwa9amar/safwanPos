"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getPacksPageData, type PacksPageData as Data } from "@/app/packs/actions";
import { PacksPageClient } from "@/components/packs/packs-page-client";
import { PacksReadOnly } from "@/components/packs/packs-read-only";
import type { PacksChannelFilter } from "@/lib/blink/types/packs";
import { useAuth } from "@/context/auth-context";
import { useIsOffline } from "@/hooks/use-is-offline";
import { usePermission } from "@/hooks/use-permission";

/**
 * Online: the page as it always was. Offline (or Blink cannot be reached): the packs this till sells, read
 * only. Packs are managed through blink-server's merchant endpoints, which have no offline queue.
 */
export function PacksPageData({ initialFilter = "online" }: { initialFilter?: PacksChannelFilter } = {}) {
  const router = useRouter();
  const { user } = useAuth();
  const offline = useIsOffline();
  // Owner / manager only. The server redirects anyone else, but a cached shell skips that: do the same here.
  const canManagePacks = usePermission("online_manage");
  const allowed = !user || canManagePacks;
  useEffect(() => {
    if (!allowed) router.replace("/");
  }, [allowed, router]);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (offline || !allowed) return;
    let live = true;
    getPacksPageData()
      .then((d) => {
        if (!live) return;
        if (d.error) setFailed(true);
        else setData(d);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [offline, allowed]);

  if (!allowed) return null;
  if (offline || failed) return <PacksReadOnly />;
  if (!data) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  return <PacksPageClient data={data} initialFilter={initialFilter} />;
}
