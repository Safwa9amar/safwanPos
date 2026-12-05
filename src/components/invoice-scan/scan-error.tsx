"use client";

import { AlertTriangle } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useTranslation } from "@/hooks/use-translation";
import type { ScanErrorCode } from "@/lib/blink/types/invoice-scan";

const KNOWN: ScanErrorCode[] = [
  "ai_unavailable",
  "ocr_failed",
  "ai_failed",
  "link_expired",
  "throttled",
  "not_found",
  "invalid",
  "network",
  "scan_not_ready",
];

/** A scan failure in the user's language; unknown codes fall back to the server's message. */
export function ScanErrorBanner({ code, message }: { code: ScanErrorCode; message?: string }) {
  const { t } = useTranslation();
  const known = KNOWN.includes(code);
  return (
    <Alert variant="destructive" role="alert">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>{t(known ? `invoice_scan.errors.${code}.title` : "invoice_scan.errors.unknown.title")}</AlertTitle>
      <AlertDescription>
        {known ? t(`invoice_scan.errors.${code}.body`) : message || t("invoice_scan.errors.unknown.body")}
      </AlertDescription>
    </Alert>
  );
}
