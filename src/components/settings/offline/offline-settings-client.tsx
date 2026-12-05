"use client";

import { WifiOff } from "lucide-react";

import { OnlineOnly } from "@/components/offline/online-only";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { OfflineSettings } from "@/lib/offline/offline-limits";
import { OfflineSettingsForm } from "./offline-settings-form";

interface OfflineSettingsClientProps {
  initialSettings: OfflineSettings | null;
  loadError: string | null;
}

export function OfflineSettingsClient({ initialSettings, loadError }: OfflineSettingsClientProps) {
  const { t } = useTranslation();

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <WifiOff className="h-5 w-5" aria-hidden />
            {t("settings.offline.title")}
          </CardTitle>
          <CardDescription>{t("settings.offline.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Saving needs Blink: while offline show the "needs internet" note instead of a form that cannot save. */}
          <OnlineOnly>
            {initialSettings ? (
              <OfflineSettingsForm initialSettings={initialSettings} />
            ) : (
              <Alert variant="destructive">
                <AlertDescription>{loadError || t("errors.unknown")}</AlertDescription>
              </Alert>
            )}
          </OnlineOnly>
        </CardContent>
      </Card>
    </div>
  );
}
