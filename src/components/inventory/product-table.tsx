
"use client";

import { useState } from "react";
import type { Product } from "@/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { MoreHorizontal, Pencil, Trash2, Printer, ImageOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeleteProductAlert } from "./delete-product-alert";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
import { getStockLevel } from "@/app/inventory/stock-level";
import { costOf, isOnBlink, isExpiringSoon, stockBarPercent } from "@/lib/inventory-overview";
import { useToast } from "@/hooks/use-toast";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { FadeImage as Image } from "@/components/ui/fade-image";
import { useCurrency } from "@/hooks/use-currency";
import { BarcodeLabelDialog } from "./barcode-label-dialog";
import { differenceInDays } from "date-fns";
import { Checkbox } from "../ui/checkbox";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

interface ProductTableProps {
  products: ProductWithCategoryAndBarcodes[];
  onEdit: (product: ProductWithCategoryAndBarcodes) => void;
  lastElementRef?: (node: HTMLElement | null) => void;
  selectedProductIds: string[];
  onSelectChange: (productId: string, checked: boolean) => void;
  onSelectAll: (checked: boolean) => void;
  /** Owner / manager only: buy price and margin are hidden from cashiers. */
  showCost: boolean;
}

const sameMoney = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

const TAG = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold";
const TAG_RED = "bg-destructive/10 text-destructive";
const TAG_AMBER = "bg-amber-500/15 text-amber-700 dark:text-amber-400";

/** The product photo; a missing or broken one shows the placeholder icon, never the alt text. */
function ProductPhoto({ src, size }: { src: string | null; size: number }) {
  const [failed, setFailed] = useState(false);
  const box = "flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-muted-foreground";
  if (!src || failed) {
    return (
      <div className={box} style={{ width: size, height: size }} aria-hidden>
        <ImageOff className="h-5 w-5" />
      </div>
    );
  }
  return (
    <div className={box} style={{ width: size, height: size }}>
      <Image src={src} alt="" width={size} height={size} className="h-full w-full object-cover" onError={() => setFailed(true)} />
    </div>
  );
}


export function ProductTable({ products, onEdit, lastElementRef, selectedProductIds, onSelectChange, onSelectAll, showCost }: ProductTableProps) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const ops = useCatalogOps();
  const { formatCurrency } = useCurrency();
  const isMobile = useIsMobile();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [productToPrint, setProductToPrint] = useState<ProductWithCategoryAndBarcodes | null>(null);

  const handleDeleteClick = (product: Product) => {
    setSelectedProduct(product);
    setIsAlertOpen(true);
  };

  const handlePrintClick = (product: ProductWithCategoryAndBarcodes) => {
    setProductToPrint(product);
  };

  const handleConfirmDelete = async () => {
    if (!selectedProduct) return;

    setIsDeleting(true);
    const result = ops ? await ops.deleteProducts([selectedProduct.id]) : ({ success: false, code: "forbidden" } as const);
    setIsDeleting(false);

    if (result.success) {
      toast({
        title: t("inventory.r.deletedOne"),
        description: t("inventory.r.deletedOneDesc", { name: selectedProduct.name }),
      });
      setIsAlertOpen(false);
      setSelectedProduct(null);
    } else {
      toast({
        variant: "destructive",
        title: t("inventory.deleteFailed"),
        description: saveFailure(result, t as never).message || t("inventory.deleteFailedDescription"),
      });
      setIsAlertOpen(false);
    }
  };

  if (products.length === 0) {
    return (
      <div className="empty-text text-center text-muted-foreground py-12">
        {t("inventory.noProducts")}
      </div>
    );
  }

  const rowMenu = (product: ProductWithCategoryAndBarcodes) => (
    <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-9 w-9 p-0 md:h-8 md:w-8">
                      <span className="sr-only">{t("inventory.r.openMenu")}</span>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onEdit(product)}>
                      <Pencil className="me-2 h-4 w-4" />
                      {t("inventory.edit")}
                    </DropdownMenuItem>
                     <DropdownMenuItem onClick={() => handlePrintClick(product)}>
                      <Printer className="me-2 h-4 w-4" />
                      {t("inventory.printBarcode")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => handleDeleteClick(product)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
                      <Trash2 className="me-2 h-4 w-4" />
                      {t("inventory.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
  );

  const areAllOnPageSelected = products.length > 0 && selectedProductIds.length === products.length;

  /** The stock number, coloured by the shared stock-level rule, with the unit and the minimum. */
  const stockText = (product: ProductWithCategoryAndBarcodes) => {
    const level = getStockLevel(product);
    return (
      <span className="whitespace-nowrap">
        <span
          dir="ltr"
          className={cn("inline-block font-extrabold tabular-nums", level === "out" && "text-destructive", level === "low" && "text-amber-600 dark:text-amber-400")}
        >
          <bdi dir="ltr">{product.stock < 0 ? `−${Math.abs(product.stock)}` : product.stock}</bdi>
        </span>{" "}
        <span className="text-xs text-muted-foreground">
          {t(`units.${product.unit}`)}
          {product.minStock > 0 && <> · {t("inventory.r.min", { count: product.minStock })}</>}
        </span>
      </span>
    );
  };

  const stockBar = (product: ProductWithCategoryAndBarcodes) => {
    const level = getStockLevel(product);
    return (
      <div className="mt-1 h-[5px] max-w-[110px] overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn("h-full origin-left rounded-full rtl:origin-right [.list-enter>tr:nth-child(-n+10)_&]:animate-grow-x", level === "out" ? "bg-destructive" : level === "low" ? "bg-amber-500" : "bg-emerald-500")}
          style={{ width: `${stockBarPercent(product.stock, product.minStock)}%` }}
        />
      </div>
    );
  };

  /** Small tags, only when there is something to say, plus the Blink dot tag. */
  const statusTags = (product: ProductWithCategoryAndBarcodes) => {
    const level = getStockLevel(product);
    const days = product.expiryDate ? differenceInDays(new Date(product.expiryDate), new Date()) : null;
    const onBlink = isOnBlink(product);
    return (
      <div className="flex flex-wrap items-center gap-1">
        {level === "out" && <span className={cn(TAG, TAG_RED)}>{t(product.stock < 0 || product.owed > 0 ? "inventory.r.tag.negative" : "inventory.r.tag.out")}</span>}
        {level === "low" && <span className={cn(TAG, TAG_AMBER)}>{t("inventory.lowStock")}</span>}
        {days != null && days < 0 && <span className={cn(TAG, TAG_RED)}>{t("inventory.r.tag.expired")}</span>}
        {days != null && days >= 0 && isExpiringSoon(product) && <span className={cn(TAG, TAG_AMBER)}>{t("inventory.r.tag.expiresIn", { days })}</span>}
        <span
          className={cn(TAG, onBlink ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground")}
          title={t(`inventory.online.${product.reviewStatus}` as any)}
        >
          <span aria-hidden>{onBlink ? "●" : "○"}</span> Blink
        </span>
      </div>
    );
  };

  const salePrice = (product: ProductWithCategoryAndBarcodes) => {
    const noOnline = product.onlinePrice <= 0 || (product.reviewStatus as string) === "unpriced";
    return (
      <div>
        <div className="whitespace-nowrap font-extrabold tabular-nums">{formatCurrency(product.price)}</div>
        {noOnline ? (
          <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">{t("inventory.r.onlineNoPrice")}</div>
        ) : (
          !sameMoney(product.onlinePrice, product.price) && (
            <div className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{t("inventory.r.online", { price: formatCurrency(product.onlinePrice) })}</div>
          )
        )}
      </div>
    );
  };

  const buyPrice = (product: ProductWithCategoryAndBarcodes) => {
    const cost = costOf(product);
    if (cost == null) {
      return (
        <button type="button" onClick={() => onEdit(product)} className="text-[12.5px] font-bold text-primary hover:underline">
          {t("inventory.r.addCost")}
        </button>
      );
    }
    return (
      <div>
        <div className="whitespace-nowrap tabular-nums">{formatCurrency(cost)}</div>
        {product.marginPct != null && (
          <div className={cn("whitespace-nowrap text-xs font-bold", product.marginPct < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400")}>
            {t("inventory.r.margin", { pct: product.marginPct })}
          </div>
        )}
      </div>
    );
  };

  const barcodeText = (product: ProductWithCategoryAndBarcodes) =>
    product.barcodes.length === 0 ? (
      "—"
    ) : (
      <span dir="ltr" className="inline-block whitespace-nowrap tabular-nums">
        {product.barcodes[0].code}
        {product.barcodes.length > 1 && <span className="ms-1 font-bold">+{product.barcodes.length - 1}</span>}
      </span>
    );

  return (
    <>
      <div className="hidden overflow-hidden rounded-2xl border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="w-12 px-4">
                <Checkbox checked={areAllOnPageSelected} onCheckedChange={(checked) => onSelectAll(!!checked)} aria-label={t("inventory.r.selectAll")} />
              </TableHead>
              <TableHead>{t("inventory.productName")}</TableHead>
              <TableHead>{t("inventory.barcode")}</TableHead>
              <TableHead>{t("inventory.price")}</TableHead>
              {showCost && <TableHead>{t("inventory.columns.buyPrice")}</TableHead>}
              <TableHead>{t("inventory.stock")}</TableHead>
              <TableHead>{t("inventory.r.col.status")}</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">{t("inventory.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((product, index) => (
              <TableRow
                key={product.id}
                ref={!isMobile && index === products.length - 1 ? lastElementRef : null}
                data-state={selectedProductIds.includes(product.id) && "selected"}
              >
                <TableCell className="px-4">
                  <Checkbox
                    checked={selectedProductIds.includes(product.id)}
                    onCheckedChange={(checked) => onSelectChange(product.id, !!checked)}
                    aria-label={t("inventory.r.selectRow", { name: product.name })}
                  />
                </TableCell>
                <TableCell className="max-w-[320px]">
                  <div className="flex items-center gap-3">
                    <ProductPhoto key={product.image ?? "none"} src={product.image} size={44} />
                    <div className="min-w-0">
                      <div className="line-clamp-2 break-words font-bold leading-tight">{product.name}</div>
                      {product.category && <div className="truncate text-xs text-muted-foreground">{product.category.name}</div>}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{barcodeText(product)}</TableCell>
                <TableCell>{salePrice(product)}</TableCell>
                {showCost && <TableCell>{buyPrice(product)}</TableCell>}
                <TableCell>
                  {stockText(product)}
                  {stockBar(product)}
                </TableCell>
                <TableCell>{statusTags(product)}</TableCell>
                <TableCell>{rowMenu(product)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="space-y-3 md:hidden">
        <li className="flex items-center gap-3 px-1">
          <Checkbox checked={areAllOnPageSelected} onCheckedChange={(checked) => onSelectAll(!!checked)} aria-label={t("inventory.r.selectAll")} />
          <span className="text-sm text-muted-foreground">{t("inventory.productName")}</span>
        </li>
        {products.map((product, index) => {
          const selected = selectedProductIds.includes(product.id);
          const cost = costOf(product);
          return (
            <li
              key={product.id}
              ref={isMobile && index === products.length - 1 ? lastElementRef : null}
              data-state={selected ? "selected" : undefined}
              className="min-w-0 space-y-2.5 rounded-2xl border bg-card p-3 data-[state=selected]:bg-muted/60"
            >
              <div className="flex items-center gap-2.5">
                <Checkbox className="shrink-0" checked={selected} onCheckedChange={(checked) => onSelectChange(product.id, !!checked)} aria-label={t("inventory.r.selectRow", { name: product.name })} />
                <ProductPhoto key={product.image ?? "none"} src={product.image} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 break-words font-bold leading-tight">{product.name}</div>
                  {(product.category || product.barcodes.length > 0) && (
                    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {product.category && <span className="truncate">{product.category.name}</span>}
                      {product.category && product.barcodes.length > 0 && <span aria-hidden>·</span>}
                      {product.barcodes.length > 0 && <span className="shrink-0">{barcodeText(product)}</span>}
                    </div>
                  )}
                </div>
                <div className="shrink-0">{rowMenu(product)}</div>
              </div>
              <div className="flex items-start justify-between gap-3">
                {salePrice(product)}
                <div className="min-w-0 text-end">
                  {stockText(product)}
                  {showCost && (
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {cost == null ? (
                        <button type="button" onClick={() => onEdit(product)} className="font-bold text-primary hover:underline">
                          {t("inventory.r.addCost")}
                        </button>
                      ) : (
                        <span className="whitespace-nowrap tabular-nums">
                          {t("inventory.columns.buyPrice")}: {formatCurrency(cost)}
                          {product.marginPct != null && (
                            <span className={cn("ms-1 font-bold", product.marginPct < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400")}>{t("inventory.r.margin", { pct: product.marginPct })}</span>
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {statusTags(product)}
            </li>
          );
        })}
      </ul>
      <DeleteProductAlert
        isOpen={isAlertOpen}
        onOpenChange={setIsAlertOpen}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
      {/* The barcode dialog expects the first barcode for printing */}
      <BarcodeLabelDialog 
        product={
          productToPrint
            ? {
                name: productToPrint.name,
                price: productToPrint.price,
                barcode: productToPrint.barcodes[0]?.code ?? "",
              }
            : null
        }
        onOpenChange={(isOpen) => !isOpen && setProductToPrint(null)}
      />
    </>
  );
}
