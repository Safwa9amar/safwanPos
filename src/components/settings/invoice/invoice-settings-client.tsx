"use client";

import { Loader2 } from "lucide-react";

import { getCompanyProfile } from "@/app/settings/invoice/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { INVOICE_SNAP_KEY } from "@/lib/offline/invoice-profile";
import { ensureOk } from "@/lib/offline/snapshots";
import { InvoiceSettingsForm } from "./invoice-settings-form";
import { PrinterSettings } from "./printer-settings";

/** Reference conversion (settings form): reads the `settings.invoice` snapshot, so it opens offline. */
export function InvoiceSettingsClient() {
  const { t } = useTranslation();
  const profile = useSnapshot<CompanyProfile>(INVOICE_SNAP_KEY, async () => ensureOk(await getCompanyProfile()).profile, { minRole: "admin_repair" });

  return (
    <div className="p-4 md:p-6 space-y-6">
      <SavedDataNote savedAt={profile.savedAt} fromCache={profile.fromCache} />
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('settings.invoice.title')}</CardTitle>
          <CardDescription>
            {t('settings.invoice.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {profile.loading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
          ) : profile.data ? (
            <InvoiceSettingsForm profile={profile.data} />
          ) : profile.error ? (
            <p className="text-sm text-destructive">{profile.error}</p>
          ) : (
            <NotSavedYet onRetry={() => void profile.refresh()} />
          )}
        </CardContent>
      </Card>
      <PrinterSettings />
    </div>
  );
}
