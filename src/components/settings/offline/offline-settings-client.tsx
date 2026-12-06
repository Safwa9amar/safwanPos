"use client";

import { Loader2, WifiOff } from "lucide-react";

import { getOfflineSettings } from "@/app/settings/offline/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { OFFLINE_HOURS_SNAP_KEY } from "@/lib/offline/offline-hours-call";
import type { OfflineSettings } from "@/lib/offline/offline-limits";
import { SnapshotFetchError } from "@/lib/offline/snapshots";
import { OfflineSettingsForm } from "./offline-settings-form";

/** Reads the `settings.offline` snapshot (owner + manager), so the hours can be seen and changed with no internet. */
export function OfflineSettingsClient() {
  const { t } = useTranslation();
  const settings = useSnapshot<OfflineSettings>(
    OFFLINE_HOURS_SNAP_KEY,
    async () => {
      const res = await getOfflineSettings();
      if (!res.settings) throw new SnapshotFetchError(res.error || "Could not load the offline settings.");
      return res.settings;
    },
    { minRole: "admin" }
  );

  return (
    <div className="p-4 md:p-6 space-y-6">
      <SavedDataNote savedAt={settings.savedAt} fromCache={settings.fromCache} />
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <WifiOff className="h-5 w-5" aria-hidden />
            {t("settings.offline.title")}
          </CardTitle>
          <CardDescription>{t("settings.offline.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {settings.loading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
          ) : settings.data ? (
            <OfflineSettingsForm settings={settings.data} />
          ) : settings.error ? (
            <Alert variant="destructive">
              <AlertDescription>{settings.error || t("errors.unknown")}</AlertDescription>
            </Alert>
          ) : (
            <NotSavedYet onRetry={() => void settings.refresh()} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
