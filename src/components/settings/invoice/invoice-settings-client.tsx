"use client";

import type { CompanyProfile } from "@/lib/blink/types/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InvoiceSettingsForm } from "./invoice-settings-form";
import { PrinterSettings } from "./printer-settings";
import { useTranslation } from "@/hooks/use-translation";

interface InvoiceSettingsClientProps {
  initialProfile: CompanyProfile | null;
}

export function InvoiceSettingsClient({ initialProfile }: InvoiceSettingsClientProps) {
  const { t } = useTranslation();

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('settings.invoice.title')}</CardTitle>
          <CardDescription>
            {t('settings.invoice.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InvoiceSettingsForm initialProfile={initialProfile} />
        </CardContent>
      </Card>
      <PrinterSettings />
    </div>
  );
}
