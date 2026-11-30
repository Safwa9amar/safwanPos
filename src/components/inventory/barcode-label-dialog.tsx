
"use client";

import { useRef } from "react";
import type { Product } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import Barcode from "react-barcode";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "react-i18next";
import { LABEL_50x30, printDocument } from "@/lib/print";
import { stickerBody } from "@/lib/print/templates/repair";
import { Printer } from "lucide-react";

/**
 * Just the fields the label renders. `barcode` is not a column on `Product`
 * (a product has many `Barcode` rows), so the caller picks the one to print.
 */
export type PrintableProduct = Pick<Product, "name" | "price"> & {
  barcode: string;
};

interface BarcodeLabelDialogProps {
  product: PrintableProduct | null;
  onOpenChange: (open: boolean) => void;
}

function BarcodeLabel({ product }: { product: PrintableProduct }) {
  const { formatCurrency } = useCurrency();
  if (!product) return null;

  return (
    <div className="flex flex-col items-center justify-center p-4 border border-dashed rounded-lg">
      <p className="text-lg font-bold text-center">{product.name}</p>
      <p className="text-2xl font-black my-2">{formatCurrency(product.price)}</p>
      <Barcode value={product.barcode} width={2} height={50} fontSize={16} />
    </div>
  );
}

export function BarcodeLabelDialog({ product, onOpenChange }: BarcodeLabelDialogProps) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const labelRef = useRef<HTMLDivElement>(null);

  /** Prints the product as a 50 x 30 mm sticker through the shared pipeline. */
  const handlePrint = () => {
    if (!product) return;
    printDocument({
      body: stickerBody({
        headline: formatCurrency(product.price),
        barcodeSvg: labelRef.current?.querySelector("svg")?.outerHTML ?? "",
        lines: [product.name],
      }),
      paper: LABEL_50x30,
      lang: i18n.language,
      title: `${t("inventory.printBarcode")} — ${product.name}`,
    }).catch((e) => console.error("Failed to print the label:", e));
  };

  const isOpen = !!product;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{t("inventory.printBarcode")}</DialogTitle>
        </DialogHeader>
        <div ref={labelRef}>
          {product && <BarcodeLabel product={product} />}
        </div>
        <DialogFooter className="no-print">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("history.close")}
          </Button>
          <Button onClick={handlePrint}>
            <Printer className="me-2 h-4 w-4" />
            {t("receipt.printButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
