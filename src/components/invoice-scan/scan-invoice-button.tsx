"use client";

import { ScanLine } from "lucide-react";
import { useState } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { OnlineOnly } from "@/components/offline/online-only";
import { useAuth } from "@/context/auth-context";
import { useDeepLink } from "@/hooks/use-deep-link";
import { useTranslation } from "@/hooks/use-translation";
import { InvoiceScanDialog } from "./invoice-scan-dialog";

/** Whether this till role may scan invoices (cost prices change): owner and manager only. */
export function useCanScanInvoices(): boolean {
  const { user } = useAuth();
  return user?.posRole === "owner" || user?.posRole === "manager";
}

/**
 * "Scan invoice" button + capture dialog. Hidden for cashiers and repair staff.
 * `deepLinkParam` opens the dialog from the search palette (`?scan=1`).
 */
export function ScanInvoiceButton({
  supplierId,
  deepLinkParam,
  ...props
}: { supplierId?: string | null; deepLinkParam?: string } & Omit<ButtonProps, "onClick">) {
  const { t } = useTranslation();
  const allowed = useCanScanInvoices();
  const [open, setOpen] = useState(false);
  useDeepLink(deepLinkParam ?? "__none__", () => allowed && setOpen(true));
  if (!allowed) return null;
  return (
    <>
      <OnlineOnly inline>
        <Button variant="outline" {...props} onClick={() => setOpen(true)}>
          <ScanLine className="me-2 h-4 w-4" />
          {t("invoice_scan.scan_button")}
        </Button>
      </OnlineOnly>
      <InvoiceScanDialog open={open} onOpenChange={setOpen} supplierId={supplierId} />
    </>
  );
}
