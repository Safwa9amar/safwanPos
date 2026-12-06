
"use client";

import { useEffect, useState } from "react";
import type { Category } from "@/types";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ProductForm } from "./product-form";
import { useTranslation } from "@/hooks/use-translation";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { ScrollArea } from "../ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { AdjustStockDialog } from "./adjust-stock-dialog";
import { ProductStockTab } from "./product-stock-tab";

interface ProductSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductWithCategoryAndBarcodes | null;
  categories: Category[];
  /** Pre-filled values from AI product discovery; `null` means "none". */
  initialData?: Partial<ProductWithCategoryAndBarcodes> | null;
  /** A barcode scanned on the page, for a new product. */
  scan?: { code: string; n: number } | null;
}

export function ProductSheet({ isOpen, onOpenChange, product, categories, initialData, scan }: ProductSheetProps) {
  const { t } = useTranslation();
  const title = product ? t("inventory.editTitle") : t("inventory.addProduct");
  const description = product ? t("inventory.editDescription") : t("inventory.addDescription");
  const [tab, setTab] = useState("details");
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [stockVersion, setStockVersion] = useState(0);
  // Live stock after an adjustment (the product prop is a snapshot until the list refreshes).
  const [stockNow, setStockNow] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setTab("details");
      setStockNow(null);
    }
  }, [isOpen]);
  useEffect(() => setStockNow(null), [product?.id]);
  
  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <ScrollArea className="h-[calc(100dvh-80px)] [&>[data-radix-scroll-area-viewport]>div]:!block">
            <div className="py-4 pe-6">
                {product ? (
                  <Tabs value={tab} onValueChange={setTab}>
                    <TabsList className="mb-4 grid w-full grid-cols-2">
                      <TabsTrigger value="details">{t("inventory.stock.tabDetails")}</TabsTrigger>
                      <TabsTrigger value="stock">{t("inventory.stock.tab")}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="details" forceMount hidden={tab !== "details"}>
                      <ProductForm
                        product={product}
                        categories={categories}
                        onFinished={() => onOpenChange(false)}
                        initialData={initialData}
                        stockOverride={stockNow}
                        onAdjust={() => setAdjustOpen(true)}
                        onViewHistory={() => setTab("stock")}
                      />
                    </TabsContent>
                    <TabsContent value="stock">
                      <ProductStockTab productId={product.id} version={stockVersion} onAdjust={() => setAdjustOpen(true)} />
                    </TabsContent>
                  </Tabs>
                ) : (
                  <ProductForm
                    product={product}
                    categories={categories}
                    onFinished={() => onOpenChange(false)}
                    initialData={initialData}
                    scan={scan}
                  />
                )}
            </div>
        </ScrollArea>
      </SheetContent>
      {product && (
        <AdjustStockDialog
          open={adjustOpen}
          onOpenChange={setAdjustOpen}
          product={{ id: product.id, name: product.name, unit: product.unit, stock: stockNow ?? product.stock, lastCost: product.lastCost }}
          onDone={(stock) => {
            setStockNow(stock);
            setStockVersion((v) => v + 1);
          }}
        />
      )}
    </Sheet>
  );
}
