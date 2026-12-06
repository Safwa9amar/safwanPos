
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
import { MoreHorizontal, Pencil, Trash2, Printer, AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeleteProductAlert } from "./delete-product-alert";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
import { getStockLevel } from "@/app/inventory/stock-level";
import { useToast } from "@/hooks/use-toast";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { Badge } from "../ui/badge";
import Image from "next/image";
import { useCurrency } from "@/hooks/use-currency";
import { BarcodeLabelDialog } from "./barcode-label-dialog";
import { format, differenceInDays } from "date-fns";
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
}


export function ProductTable({ products, onEdit, lastElementRef, selectedProductIds, onSelectChange, onSelectAll }: ProductTableProps) {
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
        title: "Product Deleted",
        description: `${selectedProduct.name} has been removed.`,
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
      <div className="text-center text-muted-foreground py-12">
        {t("inventory.noProducts")}
      </div>
    );
  }

  const getExpiryBadge = (expiryDate: Date | null) => {
    if (!expiryDate) return null;
    const daysUntilExpiry = differenceInDays(new Date(expiryDate), new Date());

    if (daysUntilExpiry < 0) {
      return <Badge variant="destructive">Expired</Badge>;
    }
    if (daysUntilExpiry <= 30) {
      return <Badge variant="destructive" className="bg-yellow-500 text-white">Expires in {daysUntilExpiry} days</Badge>;
    }
    return <span>{format(new Date(expiryDate), "PP")}</span>;
  };
  
  /**
   * Out of stock and low stock are deliberately not the same badge: one means
   * the shop cannot sell the item at all, the other means it still can but
   * should reorder. Colour alone would not carry that, so the wording differs
   * too.
   */
  const getStockBadge = (product: ProductWithCategoryAndBarcodes) => {
    const level = getStockLevel(product);
    if (level === "out") {
      return <Badge variant="destructive">{t("inventory.outOfStock")}</Badge>;
    }
    if (level === "low") {
      return (
        <Badge
          variant="outline"
          className="gap-1 border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400"
        >
          <AlertTriangle className="h-3 w-3" />
          {t("inventory.lowStock")}
        </Badge>
      );
    }
    return null;
  };

  const rowMenu = (product: ProductWithCategoryAndBarcodes) => (
    <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-9 w-9 p-0 md:h-8 md:w-8">
                      <span className="sr-only">Open menu</span>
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

  return (
    <>
      <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12 px-4">
              <Checkbox
                checked={areAllOnPageSelected}
                onCheckedChange={(checked) => onSelectAll(!!checked)}
                aria-label="Select all"
              />
            </TableHead>
            <TableHead className="w-[80px]">Image</TableHead>
            <TableHead>{t("inventory.productName")}</TableHead>
            <TableHead>{t("inventory.category")}</TableHead>
            <TableHead>{t("inventory.barcode")}</TableHead>
            <TableHead>{t("inventory.expiryDate")}</TableHead>
            <TableHead className="text-end">{t("inventory.columns.buyPrice")}</TableHead>
            <TableHead className="text-end">{t("inventory.price")}</TableHead>
            <TableHead className="text-end">{t("inventory.columns.margin")}</TableHead>
            <TableHead className="text-end">{t("inventory.stock")}</TableHead>
            <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>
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
                  aria-label={`Select ${product.name}`}
                />
              </TableCell>
              <TableCell>
                {product.image ? (
                   <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover" />
                ) : (
                  <div className="w-10 h-10 bg-muted rounded-md flex items-center justify-center text-muted-foreground text-xs">
                    No Img
                  </div>
                )}
              </TableCell>
              <TableCell className="font-medium">
                <div>{product.name}</div>
                <Badge
                  variant={product.reviewStatus === "approved" ? "default" : "secondary"}
                  className="mt-1 text-[10px]"
                  title={product.reviewNote ?? undefined}
                >
                  {t("inventory.online.title")} · {t(`inventory.online.${product.reviewStatus}` as any)}
                </Badge>
              </TableCell>
              <TableCell>
                {product.category ? (
                  <Badge variant="secondary">{product.category.name}</Badge>
                ) : (
                  <span className="text-muted-foreground text-xs">N/A</span>
                )}
              </TableCell>
              <TableCell>
                <div className="flex flex-col gap-1">
                  {product.barcodes.map(b => <Badge key={b.id} variant="outline">{b.code}</Badge>)}
                </div>
              </TableCell>
              <TableCell>
                {getExpiryBadge(product.expiryDate)}
              </TableCell>
              <TableCell className="text-end">
                {product.avgCost ?? product.lastCost ?? null ? (
                  formatCurrency((product.avgCost ?? product.lastCost) as number)
                ) : (
                  <Badge variant="outline" className="border-amber-500 text-[10px] text-amber-700 dark:text-amber-400">
                    {t("inventory.form.noBuyPrice")}
                  </Badge>
                )}
              </TableCell>
              <TableCell className="text-end">
                <div>{formatCurrency(product.price)}</div>
                {Math.round(product.onlinePrice * 100) !== Math.round(product.price * 100) && (
                  <div className="text-xs text-muted-foreground">
                    {t("inventory.online.title")}: {formatCurrency(product.onlinePrice)}
                  </div>
                )}
              </TableCell>
              <TableCell className={cn("text-end", product.marginPct != null && product.marginPct < 0 && "text-destructive font-medium")}>
                {product.marginPct != null ? <span dir="ltr">{product.marginPct}%</span> : "—"}
              </TableCell>
              <TableCell className="text-end">
                <div className="flex items-center justify-end gap-2">
                  {product.owed > 0 ? (
                    <Badge variant="destructive" dir="ltr">−{product.owed}</Badge>
                  ) : (
                    getStockBadge(product)
                  )}
                  <span>{product.stock} {t(`units.${product.unit}`)}</span>
                </div>
              </TableCell>
              <TableCell className="text-end">
                {rowMenu(product)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      <ul className="space-y-3 md:hidden">
        <li className="flex items-center gap-3 px-1">
          <Checkbox
            checked={areAllOnPageSelected}
            onCheckedChange={(checked) => onSelectAll(!!checked)}
            aria-label="Select all"
          />
          <span className="text-sm text-muted-foreground">{t("inventory.productName")}</span>
        </li>
        {products.map((product, index) => {
          const cost = product.avgCost ?? product.lastCost ?? null;
          const selected = selectedProductIds.includes(product.id);
          return (
            <li
              key={product.id}
              ref={isMobile && index === products.length - 1 ? lastElementRef : null}
              data-state={selected ? "selected" : undefined}
              className="min-w-0 space-y-3 rounded-2xl border bg-card p-3 data-[state=selected]:bg-muted/60"
            >
              <div className="flex items-start gap-3">
                <Checkbox
                  className="mt-1 shrink-0"
                  checked={selected}
                  onCheckedChange={(checked) => onSelectChange(product.id, !!checked)}
                  aria-label={`Select ${product.name}`}
                />
                {product.image ? (
                  <Image src={product.image} alt={product.name} width={48} height={48} className="h-12 w-12 shrink-0 rounded-md object-cover" />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">No Img</div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="break-words font-medium">{product.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {product.category && <Badge variant="secondary">{product.category.name}</Badge>}
                    <Badge
                      variant={product.reviewStatus === "approved" ? "default" : "secondary"}
                      className="text-[10px]"
                      title={product.reviewNote ?? undefined}
                    >
                      {t("inventory.online.title")} · {t(`inventory.online.${product.reviewStatus}` as any)}
                    </Badge>
                  </div>
                </div>
                <div className="shrink-0">{rowMenu(product)}</div>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{t("inventory.price")}</div>
                  <div className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(product.price)}</div>
                  {Math.round(product.onlinePrice * 100) !== Math.round(product.price * 100) && (
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {t("inventory.online.title")}: {formatCurrency(product.onlinePrice)}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{t("inventory.columns.buyPrice")}</div>
                  {cost != null ? (
                    <div className="whitespace-nowrap tabular-nums">{formatCurrency(cost)}</div>
                  ) : (
                    <Badge variant="outline" className="border-amber-500 text-[10px] text-amber-700 dark:text-amber-400">
                      {t("inventory.form.noBuyPrice")}
                    </Badge>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{t("inventory.stock")}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {product.owed > 0 ? <Badge variant="destructive" dir="ltr">−{product.owed}</Badge> : getStockBadge(product)}
                    <span className="whitespace-nowrap tabular-nums">{product.stock} {t(`units.${product.unit}`)}</span>
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{t("inventory.columns.margin")}</div>
                  <div className={cn("tabular-nums", product.marginPct != null && product.marginPct < 0 && "font-medium text-destructive")}>
                    {product.marginPct != null ? <span dir="ltr">{product.marginPct}%</span> : "—"}
                  </div>
                </div>
                {product.expiryDate && (
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">{t("inventory.expiryDate")}</div>
                    <div>{getExpiryBadge(product.expiryDate)}</div>
                  </div>
                )}
                {product.barcodes.length > 0 && (
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">{t("inventory.barcode")}</div>
                    <div className="flex flex-wrap gap-1">
                      {product.barcodes.map((b) => (
                        <Badge key={b.id} variant="outline" className="max-w-full break-all">{b.code}</Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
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
