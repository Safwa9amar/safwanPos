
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
import { ProductForm, type CreatedProduct } from "./product-form";
import { useTranslation } from "@/hooks/use-translation";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { AdjustStockDialog } from "./adjust-stock-dialog";
import type { EditTab } from "@/lib/product-edit";

interface ProductSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductWithCategoryAndBarcodes | null;
  categories: Category[];
  /** Pre-filled values from AI product discovery; `null` means "none". */
  initialData?: Partial<ProductWithCategoryAndBarcodes> | null;
  /** A barcode scanned on the page, for a new product. */
  scan?: { code: string; n: number } | null;
  /** New product opened from a purchase order (see ProductForm). */
  purchase?: boolean;
  onCreated?: (p: CreatedProduct) => void;
}

export function ProductSheet({ isOpen, onOpenChange, product, categories, initialData, scan, purchase, onCreated }: ProductSheetProps) {
  const { t } = useTranslation();
  const title = product ? t("inventory.editTitle") : t("inventory.addProduct");
  const description = product ? t("inventory.editDescription") : t("inventory.addDescription");
  const [tab, setTab] = useState<EditTab>("details");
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
      {product ? (
        // The form owns the layout: sticky header + tabs, a scrolling body, a sticky footer.
        <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <SheetHeader className="sr-only">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          <ProductForm
            product={product}
            categories={categories}
            onFinished={() => onOpenChange(false)}
            initialData={initialData}
            stockOverride={stockNow}
            onAdjust={() => setAdjustOpen(true)}
            tab={tab}
            onTabChange={setTab}
            stockVersion={stockVersion}
          />
        </SheetContent>
      ) : (
        // New product: the form owns the layout too (header with the sheet's title, steps, scrolling cards, footer).
        <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <ProductForm
            product={product}
            categories={categories}
            onFinished={() => onOpenChange(false)}
            initialData={initialData}
            scan={scan}
            purchase={purchase}
            onCreated={onCreated}
          />
        </SheetContent>
      )}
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
