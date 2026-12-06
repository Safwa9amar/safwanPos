
"use client";

import { useState } from "react";
import type { DirectPurchase, ProductOption } from "@/lib/blink/types/suppliers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PlusCircle, ShoppingCart, DollarSign, PackagePlus } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { DirectPurchaseSheet } from "./direct-purchase-sheet";
import { PurchasesList } from "./purchases-list";
import { useCurrency } from "@/hooks/use-currency";
import { OnlineOnly } from "@/components/offline/online-only";
import { ScanInvoiceButton } from "@/components/invoice-scan/scan-invoice-button";
import { useDeepLink } from "@/hooks/use-deep-link";

interface PurchasesPageClientProps {
  initialPurchases: DirectPurchase[];
  allProducts: ProductOption[];
}

export function PurchasesPageClient({ initialPurchases, allProducts }: PurchasesPageClientProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  // `?new=1` (header "Create" menu, ⌘K) opens the direct-purchase sheet.
  useDeepLink("new", () => setIsSheetOpen(true));

  const onSheetClose = () => {
    setIsSheetOpen(false);
  }

  const totalCost = initialPurchases.reduce((sum, p) => sum + p.totalCost, 0);

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Purchases</CardTitle>
                <ShoppingCart className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
                <div className="text-2xl font-bold">{initialPurchases.length}</div>
            </CardContent>
        </Card>
        <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Cost</CardTitle>
                <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
                <div className="text-2xl font-bold">{formatCurrency(totalCost)}</div>
            </CardContent>
        </Card>
      </div>
      <Card className="shadow-lg">
        <CardHeader className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2"><PackagePlus /> {t('purchases.title')}</CardTitle>
            <CardDescription>{t('purchases.description')}</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <OnlineOnly inline>
              <ScanInvoiceButton deepLinkParam="scan" />
            </OnlineOnly>
            <Button onClick={() => setIsSheetOpen(true)}>
              <PlusCircle className="me-2 h-4 w-4" />
              {t("purchases.log_purchase")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <PurchasesList purchases={initialPurchases} />
        </CardContent>
      </Card>
      
      <DirectPurchaseSheet
        isOpen={isSheetOpen}
        onOpenChange={onSheetClose}
        products={allProducts}
      />
    </div>
  );
}
