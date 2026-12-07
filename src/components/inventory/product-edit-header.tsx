"use client";

import { useLayoutEffect, useRef } from "react";
import { ImageIcon, Pencil } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import type { ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { lacksBuyPrice, onlineState, stockIsLow, type EditTab } from "@/lib/product-edit";
import { cn } from "@/lib/utils";

const TABS: EditTab[] = ["details", "stock", "history"];

interface Props {
  product: ProductWithCategoryAndBarcodes;
  name: string;
  image: string;
  stock: number;
  minStock: number;
  categoryName: string | null;
  tab: EditTab;
  onTabChange: (tab: EditTab) => void;
  /** Entries in the price history; null until loaded. */
  historyCount: number | null;
  onEditPhoto: () => void;
}

/** Sticky top of the edit sheet: photo, name, state badges and the three tabs. */
export function ProductEditHeader({ product, name, image, stock, minStock, categoryName, tab, onTabChange, historyCount, onEditPhoto }: Props) {
  const { t } = useTranslation();
  const online = onlineState(product.reviewStatus, product.onlinePrice);
  const low = stockIsLow(stock, minStock);
  const noBuy = lacksBuyPrice(product.avgCost, product.lastCost, product.unknownCostQty);
  const tag = "whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold";

  // The underline is one element that slides to the active tab (transform only: a 1px bar scaled to the tab's width).
  // Positioned with the tabs' physical offsets, so it is right in RTL too. The first placement does not animate.
  const listRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const list = listRef.current;
    const bar = barRef.current;
    if (!list || !bar) return;
    const place = () => {
      const el = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!el) return;
      bar.style.transition = placed.current ? "" : "none";
      bar.style.transform = `translateX(${el.offsetLeft}px) scaleX(${el.offsetWidth})`;
      placed.current = true;
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { placed.current = false; place(); }) : null;
    ro?.observe(list);
    return () => ro?.disconnect();
  }, [tab, historyCount]);

  return (
    <header className="shrink-0 border-b bg-card px-4 pt-4">
      <div className="flex items-center gap-3 pe-8">
        <button
          type="button"
          onClick={onEditPhoto}
          aria-label={t("inventory.edit.changePhoto")}
          className="relative grid h-[60px] w-[60px] shrink-0 place-items-center rounded-2xl border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" className="h-full w-full rounded-2xl object-cover" />
          ) : (
            <ImageIcon className="h-6 w-6 text-muted-foreground" aria-hidden />
          )}
          <span className="absolute -bottom-1 -end-1 grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-card bg-foreground text-background">
            <Pencil className="h-3 w-3" aria-hidden />
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="truncate text-base font-extrabold" title={name}>
            {name}
          </h2>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className={cn(tag, online === "visible" ? "bg-success/15 text-success" : online === "rejected" ? "bg-destructive/10 text-destructive" : "bg-warning/15 text-warning")}>
              {online === "visible" && "● "}
              {t(`inventory.edit.online.${online}` as any)}
            </span>
            <span className={cn(tag, low ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
              {t("inventory.edit.stockBadge")} <bdi dir="ltr" className="tabular-nums">{stock}</bdi>
            </span>
            {noBuy && <span className={cn(tag, "bg-warning/15 text-warning")}>{t("inventory.form.noBuyPrice")}</span>}
            {categoryName && <span className={cn(tag, "bg-muted text-muted-foreground")}>{categoryName}</span>}
          </div>
        </div>
      </div>
      <div ref={listRef} role="tablist" className="relative -mx-1 mt-3 flex gap-1 overflow-x-auto">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`product-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`product-pane-${id}`}
            onClick={() => onTabChange(id)}
            className={cn(
              "press whitespace-nowrap border-b-[3px] border-transparent px-3.5 py-2.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === id ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t(`inventory.edit.tab.${id}` as any)}
            {id === "history" && historyCount != null && (
              <span className="ms-1.5 rounded-full bg-muted px-2 text-xs tabular-nums text-muted-foreground">{historyCount}</span>
            )}
          </button>
        ))}
        <span ref={barRef} aria-hidden style={{ left: 0, transformOrigin: "0 50%" }} className="pointer-events-none absolute bottom-0 h-[3px] w-px bg-primary transition-transform duration-200 ease-out" />
      </div>
    </header>
  );
}
