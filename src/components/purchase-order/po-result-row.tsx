"use client";

import { Library, Package, Plus } from "lucide-react";
import { FadeImage as Image } from "@/components/ui/fade-image";

import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { LibraryHit, PurchaseProduct } from "@/lib/blink/types/purchase-order";
import { cn } from "@/lib/utils";

export function Thumb({ src, library }: { src: string | null; library?: boolean }) {
  return (
    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
      {src ? <Image src={src} alt="" fill sizes="40px" className="object-cover" unoptimized /> : library ? <Library className="h-5 w-5" /> : <Package className="h-5 w-5" />}
    </div>
  );
}

/** A store product result: stock vs min (red pill when low), last cost from the supplier, ＋ add. */
export function PoProductRow({
  product,
  selected,
  onAdd,
  rowRef,
}: {
  product: PurchaseProduct;
  selected: boolean;
  onAdd: () => void;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const low = product.minStock != null && product.minStock > 0 && product.stock < product.minStock;
  return (
    <div
      ref={rowRef}
      className={cn("grid grid-cols-[40px_1fr_auto_auto] items-center gap-3 rounded-xl border bg-card p-2", selected && "border-primary ring-2 ring-primary/20")}
    >
      <Thumb src={product.image} />
      <div className="min-w-0">
        <p className="truncate font-bold">{product.name}</p>
        {product.barcode && <p className="font-mono text-xs text-muted-foreground" dir="ltr">{product.barcode}</p>}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={cn("rounded-full px-2 py-0.5 font-semibold", low ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success")}>
            {low ? t("po.new.stock_min", { stock: product.stock, min: product.minStock }) : t("po.new.stock", { stock: product.stock })}
          </span>
          <span className="text-muted-foreground">
            {product.lastCost != null ? t("po.new.last_from_supplier", { cost: formatCurrency(product.lastCost) }) : product.costPrice != null ? t("po.new.last_cost", { cost: formatCurrency(product.costPrice) }) : ""}
          </span>
        </p>
      </div>
      <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">{t("po.new.source.mine")}</span>
      <button type="button" onClick={onAdd} aria-label={t("po.new.add")} className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary hover:bg-primary/20">
        <Plus className="h-5 w-5" />
      </button>
    </div>
  );
}

/** A Blink Library result: "＋ Add to store" (owner/manager) opens the library card. */
export function PoLibraryRow({
  hit,
  canAdd,
  selected,
  onPick,
  rowRef,
}: {
  hit: LibraryHit;
  canAdd: boolean;
  selected: boolean;
  onPick: () => void;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      ref={rowRef}
      className={cn("grid grid-cols-[40px_1fr_auto_auto] items-center gap-3 rounded-xl border bg-card p-2", selected && "border-primary ring-2 ring-primary/20")}
    >
      <Thumb src={hit.image} library />
      <div className="min-w-0">
        <p className="truncate font-bold">{hit.name}</p>
        {hit.barcode && <p className="font-mono text-xs text-muted-foreground" dir="ltr">{hit.barcode}</p>}
        <p className="truncate text-xs text-muted-foreground">{t("po.new.library.hint")}</p>
      </div>
      <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{t("po.new.source.library")}</span>
      {canAdd ? (
        <button type="button" onClick={onPick} className="h-9 rounded-xl bg-secondary px-3 text-xs font-bold text-secondary-foreground hover:bg-secondary/80">
          <Plus className="me-1 inline h-4 w-4" />
          {t("po.new.library.add_to_store")}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
