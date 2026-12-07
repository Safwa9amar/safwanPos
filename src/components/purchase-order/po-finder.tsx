"use client";

import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { AlertTriangle, Barcode, Library, ScanLine, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { useTranslation } from "@/hooks/use-translation";
import type { LibraryHit, PurchaseProduct, PurchaseSource, UsualProduct } from "@/lib/blink/types/purchase-order";
import { cn } from "@/lib/utils";
import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { PoLibraryCard } from "./po-library-card";
import { PoLibraryRow, PoProductRow } from "./po-result-row";
import type { PoNotice } from "./use-po-scan";

export type FinderItem = { kind: "product"; product: PurchaseProduct } | { kind: "library"; hit: LibraryHit };

const TABS: PurchaseSource[] = ["all", "mine", "library", "low"];

/** Left column: always-focused search/scan box, tabs, usual chips, results, notice, keyboard hints. */
export function PoFinder({
  supplierName,
  hasSupplier,
  canCreate,
  inputRef,
  query,
  onQuery,
  onEnter,
  onKeyDown,
  source,
  onSource,
  usual,
  low,
  items,
  selected,
  loading,
  failed,
  libraryOffline = false,
  notice,
  onDismissNotice,
  libraryBusy,
  onAddLibrary,
  onAddProduct,
  onPickLibrary,
  onAddUsual,
  onAddAllUsual,
}: {
  supplierName: string;
  hasSupplier: boolean;
  canCreate: boolean;
  inputRef: React.RefObject<HTMLInputElement>;
  query: string;
  onQuery: (v: string) => void;
  onEnter: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  source: PurchaseSource;
  onSource: (s: PurchaseSource) => void;
  usual: UsualProduct[];
  low: PurchaseProduct[];
  items: FinderItem[];
  selected: number;
  loading: boolean;
  failed: boolean;
  /** The Library tab is selected without internet. */
  libraryOffline?: boolean;
  notice: PoNotice | null;
  onDismissNotice: () => void;
  libraryBusy: boolean;
  onAddLibrary: (hit: LibraryHit, v: { onlinePrice: number; costPrice?: number }) => void;
  onAddProduct: (p: PurchaseProduct) => void;
  onPickLibrary: (hit: LibraryHit) => void;
  onAddUsual: (p: UsualProduct) => void;
  onAddAllUsual: () => void;
}) {
  const { t } = useTranslation();
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const showSuggestions = !query.trim() && source !== "low";

  useEffect(() => {
    rows.current[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const tabLabel: Record<PurchaseSource, string> = {
    all: t("po.new.tab.all"),
    mine: t("po.new.tab.mine"),
    library: t("po.new.tab.library"),
    low: t("po.new.tab.low"),
  };

  return (
    <div className="rounded-2xl border bg-card p-3">
      <div className="flex items-center gap-2 rounded-xl border-2 border-primary bg-background px-3 py-2 shadow-[0_0_0_4px_hsl(var(--primary)/0.12)]">
        <Barcode className="h-5 w-5 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          id="po-search"
          autoFocus
          autoComplete="off"
          inputMode="search"
          disabled={!hasSupplier}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnter();
            } else onKeyDown(e);
          }}
          placeholder={hasSupplier ? t("po.new.search_placeholder") : t("po.new.pick_supplier_first")}
          aria-label={t("po.new.search_placeholder")}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
        {query && (
          <button type="button" onClick={() => onQuery("")} aria-label={t("po.new.clear_search")} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        )}
        {hasSupplier && (
          <span className="hidden items-center gap-1.5 text-xs font-semibold text-success sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-success shadow-[0_0_0_3px_hsl(var(--success)/0.2)]" />
            {t("po.new.scanner_ready")}
          </span>
        )}
        <kbd className="rounded-md border border-b-2 bg-muted px-1.5 text-xs text-muted-foreground">F2</kbd>
      </div>

      {notice && (
        <div aria-live="polite">
          <div
            className={cn(
              "mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold",
              notice.tone === "ok" && "bg-success/10 text-success",
              notice.tone === "library" && "bg-secondary text-secondary-foreground",
              notice.tone === "unknown" && "bg-warning/10 text-warning",
              notice.tone === "error" && "bg-destructive/10 text-destructive"
            )}
          >
            {notice.tone === "library" ? <Library className="h-4 w-4 shrink-0" /> : notice.tone === "ok" ? <ScanLine className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
            <span className="min-w-0 flex-1">{notice.text}</span>
            <button type="button" onClick={onDismissNotice} aria-label={t("po.new.dismiss")}><X className="h-4 w-4" /></button>
          </div>
          {notice.tone === "library" && (
            <PoLibraryCard
              key={notice.library.id}
              hit={notice.library}
              canAdd={canCreate}
              busy={libraryBusy}
              onAdd={(v) => onAddLibrary(notice.library, v)}
              onCancel={onDismissNotice}
            />
          )}
        </div>
      )}

      <div className="mb-2 mt-3 flex flex-wrap gap-1.5" role="tablist">
        {TABS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={source === s}
            onClick={() => onSource(s)}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", source === s ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted")}
          >
            {tabLabel[s]}
            {s === "low" && low.length > 0 && <b className="ms-1.5 font-semibold opacity-70">{low.length}</b>}
          </button>
        ))}
      </div>

      {libraryOffline && <NeedsInternetNote messageKey="sync.needsInternet" />}

      {showSuggestions && hasSupplier && (
        <div className="space-y-3">
          {usual.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("po.new.usual_from", { name: supplierName })}</h3>
              <div className="flex flex-wrap gap-1.5">
                {usual.slice(0, 8).map((p) => (
                  <button key={p.id} type="button" onClick={() => onAddUsual(p)} className="rounded-full border border-dashed bg-card px-3 py-1 text-sm font-semibold hover:border-primary hover:text-primary">
                    ＋ {p.name}
                  </button>
                ))}
                {usual.length > 1 && (
                  <button type="button" onClick={onAddAllUsual} className="rounded-full border border-dashed bg-card px-3 py-1 text-sm font-semibold text-muted-foreground hover:border-primary hover:text-primary">
                    {t("po.new.add_all_usual", { count: usual.length })}
                  </button>
                )}
              </div>
            </section>
          )}
          {low.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("po.new.low_suggestions")}</h3>
              <div className="space-y-1.5">
                {low.slice(0, 4).map((p) => (
                  <PoProductRow key={p.id} product={p} selected={false} onAdd={() => onAddProduct(p)} />
                ))}
              </div>
            </section>
          )}
          {usual.length === 0 && low.length === 0 && <p className="empty-text py-6 text-center text-sm text-muted-foreground">{t("po.new.empty_finder")}</p>}
        </div>
      )}

      {!showSuggestions && hasSupplier && (
        <section aria-busy={loading}>
          {query.trim() && <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("po.new.results_for", { q: query.trim() })}</h3>}
          <div className="space-y-1.5">
            {items.map((it, i) =>
              it.kind === "product" ? (
                <PoProductRow key={`p-${it.product.id}`} product={it.product} selected={i === selected} onAdd={() => onAddProduct(it.product)} rowRef={(el) => { rows.current[i] = el; }} />
              ) : (
                <PoLibraryRow key={`l-${it.hit.id}`} hit={it.hit} canAdd={canCreate} selected={i === selected} onPick={() => onPickLibrary(it.hit)} rowRef={(el) => { rows.current[i] = el; }} />
              )
            )}
          </div>
          {!loading && items.length === 0 && (
            <p className="empty-text py-6 text-center text-sm text-muted-foreground">{failed ? t("po.new.search_failed") : t("po.new.no_results")}</p>
          )}
          {loading && items.length === 0 && <p className="empty-text py-6 text-center text-sm text-muted-foreground">{t("po.new.searching")}</p>}
        </section>
      )}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><ShortcutHint id="po_focus_search" className="!inline-flex" /> {t("po.new.hint.search")}</span>
        <span><kbd className="rounded border px-1">↑</kbd><kbd className="rounded border px-1">↓</kbd> {t("po.new.hint.choose")}</span>
        <span><kbd className="rounded border px-1">Enter</kbd> {t("po.new.hint.add")}</span>
        <span><kbd className="rounded border px-1">+</kbd>/<kbd className="rounded border px-1">−</kbd> {t("po.new.hint.qty")}</span>
        <span className="inline-flex items-center gap-1"><ShortcutHint id="po_save" className="!inline-flex" /> {t("po.new.hint.save")}</span>
      </div>
    </div>
  );
}
