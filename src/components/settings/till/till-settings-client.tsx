"use client";

import { Loader2, ScanBarcode } from "lucide-react";

import { loadTillSettings } from "@/lib/offline/settings-loaders";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { TILL_SNAP_KEY } from "@/lib/offline/till-settings-call";
import type { TillSettings } from "@/lib/till-settings";
import { NumpadSettingsCard } from "./numpad-settings-card";
import { TillSettingsForm } from "./till-settings-form";

/** Reads the `settings.till` snapshot (owner + manager), so the till rules can be seen and changed with no internet. */
export function TillSettingsClient() {
  const { t } = useTranslation();
  const settings = useSnapshot<TillSettings>(TILL_SNAP_KEY, loadTillSettings, { minRole: "perm:settings" });

  return (
    <div className="p-4 md:p-6 space-y-6">
      <SavedDataNote savedAt={settings.savedAt} fromCache={settings.fromCache} />
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5" aria-hidden />
            {t("settings.till.title")}
          </CardTitle>
          <CardDescription>{t("settings.till.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {settings.loading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
          ) : settings.data ? (
            <TillSettingsForm settings={settings.data} />
          ) : settings.error ? (
            <Alert variant="destructive">
              <AlertDescription>{settings.error || t("errors.unknown")}</AlertDescription>
            </Alert>
          ) : (
            <NotSavedYet onRetry={() => void settings.refresh()} />
          )}
        </CardContent>
      </Card>
      <NumpadSettingsCard />
    </div>
  );
}
