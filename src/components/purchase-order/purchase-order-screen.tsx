"use client";

import { useShortcut } from "@/hooks/use-shortcuts";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { addLibraryForOrder } from "@/app/suppliers/purchase-order-actions";
import { failureText } from "@/components/suppliers/failure-text";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { useSupplierOps } from "@/hooks/use-supplier-ops";
import { SupplierSheet } from "@/components/suppliers/supplier-sheet";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { LibraryHit, PaymentMode, PurchaseProduct, PurchaseSource } from "@/lib/blink/types/purchase-order";
import type { Supplier } from "@/lib/blink/types/suppliers";
import {
  addOrMergeLine,
  detectIntent,
  isScannerChar,
  lineFromProduct,
  moveSelection,
  orderTotals,
  restoreDraftLines,
  stepQuantity,
  updateLine,
  validatePayment,
  type LineOrigin,
  type PoDraft,
  type PoLine,
} from "@/lib/purchase-order/model";
import { PoFinder, type FinderItem } from "./po-finder";
import { PoHeader } from "./po-header";
import { PoOrderPanel } from "./po-order-panel";
import { PoPaymentBlock } from "./po-payment-block";
import { PoQuickCreateSheet, type QuickCreateValues } from "./po-quick-create-sheet";
import { usePoScan } from "./use-po-scan";
import { usePurchaseFinder } from "./use-purchase-finder";
import { usePermission } from "@/hooks/use-permission";

const draftKey = (supplierId: string) => `po-draft-${supplierId}`;

/** True when a key press landed in something that takes typing (a scanner burst must then be left alone). */
function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

export function PurchaseOrderScreen({ initialSuppliers, initialSupplierId }: { initialSuppliers: Supplier[]; initialSupplierId?: string }) {
  const { t: tr } = useTranslation();
  const t = tr as (key: string, o?: Record<string, unknown>) => string;
  const { toast } = useToast();
  const router = useRouter();
  const { user } = useAuth();
  const canCreate = usePermission("purchases");

  // The suppliers are this PC's copy, live: one created here (or by a pull) shows up on its own.
  const suppliers = initialSuppliers;
  const ops = useSupplierOps();
  const catalogOps = useCatalogOps();
  const knownBeforeNew = useRef<Set<string> | null>(null);
  const [supplierId, setSupplierId] = useState(initialSuppliers.some((s) => s.id === initialSupplierId) ? (initialSupplierId as string) : "");
  const [supplierSheet, setSupplierSheet] = useState(false);
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [receiveNow, setReceiveNow] = useState(false);
  const [payMode, setPayMode] = useState<PaymentMode>("credit");
  const [payAmount, setPayAmount] = useState<number | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [lines, setLines] = useState<PoLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [draftAt, setDraftAt] = useState<Date | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [touchedId, setTouchedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<PurchaseSource>("all");
  const [cursor, setCursor] = useState(0);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<PoLine[]>([]);
  const loadedFor = useRef<string | null>(null);
  const flashTimer = useRef<number | null>(null);

  const supplier = useMemo(() => suppliers.find((s) => s.id === supplierId) ?? null, [suppliers, supplierId]);
  const finder = usePurchaseFinder(supplierId, query, source);
  const totals = useMemo(() => orderTotals(lines), [lines]);
  const lastOrderAt = useMemo(() => finder.usual.reduce<Date | null>((m, p) => (p.lastBoughtAt && (!m || p.lastBoughtAt > m) ? p.lastBoughtAt : m), null), [finder.usual]);

  const commit = useCallback((next: PoLine[]) => {
    linesRef.current = next;
    setLines(next);
  }, []);
  const focusSearch = useCallback(() => {
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, []);
  const flash = useCallback((id: string) => {
    setFlashId(id);
    setTouchedId(id);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashId(null), 1200);
  }, []);

  /** Adds `qty` of a product (+qty on the existing line). Returns the quantity now in the order. */
  const addProduct = useCallback(
    (p: PurchaseProduct, origin: LineOrigin = "store", qty = 1): number => {
      const r = addOrMergeLine(linesRef.current, lineFromProduct(p, origin), qty);
      commit(r.lines);
      flash(p.id);
      return r.quantity;
    },
    [commit, flash]
  );

  const scanner = usePoScan({ supplierId, canCreate, addProduct: (p) => addProduct(p), t });

  // ── Draft: load when the supplier changes, save on every change (localStorage may throw). ──
  useEffect(() => {
    loadedFor.current = null;
    let restored: PoLine[] = [];
    let date = "";
    let note = "";
    if (supplierId) {
      try {
        const raw = localStorage.getItem(draftKey(supplierId));
        if (raw) {
          const d = JSON.parse(raw) as Partial<PoDraft>;
          restored = restoreDraftLines(d.items);
          date = d.expectedDeliveryDate ? String(d.expectedDeliveryDate).slice(0, 10) : "";
          note = d.notes ?? "";
          if (restored.length > 0) toast({ title: t("po.new.draft_loaded"), description: t("po.new.draft_loaded_desc"), sound: null });
        }
      } catch {
        try { localStorage.removeItem(draftKey(supplierId)); } catch { /* storage unavailable */ }
      }
    }
    commit(restored);
    setExpectedDate(date);
    setNotes(note);
    setDraftAt(null);
    setTouchedId(null);
    setQuery("");
    setCursor(0);
    loadedFor.current = supplierId || null;
    if (supplierId) focusSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId]);

  useEffect(() => {
    if (!supplierId || loadedFor.current !== supplierId) return;
    try {
      if (lines.length === 0 && !notes && !expectedDate) {
        localStorage.removeItem(draftKey(supplierId));
        return;
      }
      const draft: PoDraft = { v: 2, supplierId, items: lines, notes, expectedDeliveryDate: expectedDate || undefined };
      localStorage.setItem(draftKey(supplierId), JSON.stringify(draft));
      setDraftAt(new Date());
    } catch {
      /* private mode / quota: the draft is a convenience */
    }
  }, [lines, notes, expectedDate, supplierId]);

  // ── Results list the arrow keys walk over. ──
  const items: FinderItem[] = useMemo(
    () => [
      ...finder.products.map((product): FinderItem => ({ kind: "product", product })),
      ...finder.library.map((hit): FinderItem => ({ kind: "library", hit })),
    ],
    [finder.products, finder.library]
  );
  const selected = items.length > 0 ? Math.min(cursor, items.length - 1) : -1;

  // ── Actions ──
  const addItem = useCallback(
    (it: FinderItem | undefined) => {
      if (!it) return;
      if (it.kind === "product") {
        addProduct(it.product);
        setQuery("");
        focusSearch();
      } else if (canCreate) {
        scanner.setNotice({ tone: "library", text: t("po.new.scan.in_library_pick"), library: it.hit });
      }
    },
    [addProduct, canCreate, focusSearch, scanner, t]
  );

  const addLibrary = async (hit: LibraryHit, v: { onlinePrice: number; costPrice?: number }) => {
    setLibraryBusy(true);
    const r = await addLibraryForOrder({ libraryId: hit.id, onlinePrice: v.onlinePrice, posPrice: v.onlinePrice, costPrice: v.costPrice });
    setLibraryBusy(false);
    if (!r.product) {
      scanner.setNotice({ tone: "error", text: r.error ?? t("po.new.library.failed") });
      return;
    }
    addProduct({ ...r.product, costPrice: v.costPrice ?? r.product.costPrice }, "library");
    scanner.setNotice({ tone: "ok", text: t("po.new.library.added", { name: r.product.name }) });
    setQuery("");
    focusSearch();
  };

  const quickCreate = async (v: QuickCreateValues) => {
    if (!scanner.createCode) return;
    setCreateBusy(true);
    const made = catalogOps
      ? await catalogOps.createProduct({ name: v.name, barcodes: [scanner.createCode], price: v.price, costPrice: v.cost > 0 ? v.cost : null, stock: 0, minStock: 0, category: "", unit: v.unit, image: "", productionDate: null, expiryDate: null })
      : null;
    const r: { product?: PurchaseProduct; error?: string } =
      made && made.success
        ? { product: { id: made.id, name: v.name.trim(), image: null, barcode: scanner.createCode, stock: 0, minStock: null, unit: v.unit.toLowerCase(), costPrice: v.cost > 0 ? v.cost : null, posPrice: v.price, lastCost: null, lastBoughtAt: null } }
        : { error: made ? (made.code === "offline_blocked" ? t("offline.blocked.error") : made.code === "forbidden" ? t("inventory.local.err.forbidden") : made.code === "barcode_taken" ? t("inventory.local.err.barcode_taken", { title: made.detail ?? "" }) : t("po.new.create.failed")) : t("pos.tillNotReady") };
    setCreateBusy(false);
    if (!r.product) {
      toast({ variant: "destructive", title: t("po.new.create.failed"), description: r.error });
      return;
    }
    addProduct({ ...r.product, costPrice: v.cost > 0 ? v.cost : null }, "new");
    scanner.setCreateCode(null);
    scanner.setNotice({ tone: "ok", text: t("po.new.create.added", { name: r.product.name }) });
    focusSearch();
  };

  const adjustTouched = (delta: 1 | -1) => {
    const id = touchedId ?? linesRef.current[0]?.productId;
    const line = linesRef.current.find((l) => l.productId === id);
    if (!line) return;
    commit(updateLine(linesRef.current, line.productId, { quantity: stepQuantity(line.quantity, delta) }));
    flash(line.productId);
  };

  const onSearchEnter = () => {
    const intent = detectIntent(query);
    if (intent.kind === "scan") {
      setQuery("");
      scanner.scan(intent.code);
    } else if (intent.kind === "search") {
      addItem(items[selected >= 0 ? selected : 0]);
    }
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setCursor(moveSelection(selected, e.key === "ArrowDown" ? 1 : -1, items.length));
    } else if (e.key === "Escape") {
      setQuery("");
    } else if (!query && (e.key === "+" || e.key === "=")) {
      e.preventDefault();
      adjustTouched(1);
    } else if (!query && (e.key === "-" || e.key === "−")) {
      e.preventDefault();
      adjustTouched(-1);
    }
  };

  const reset = () => {
    commit([]);
    setNotes("");
    setExpectedDate("");
    setTouchedId(null);
    setPayAmount(null);
    setPayError(null);
    scanner.setNotice(null);
    if (supplierId) {
      try { localStorage.removeItem(draftKey(supplierId)); } catch { /* ignore */ }
    }
    setDraftAt(null);
    focusSearch();
  };

  const save = async () => {
    if (saving) return;
    if (!supplierId) return toast({ variant: "destructive", title: t("po.new.err.no_supplier") });
    if (linesRef.current.length === 0) return toast({ variant: "destructive", title: t("po.new.err.empty"), description: t("po.new.err.empty_desc") });
    let payment: { mode: PaymentMode; amount?: number } | undefined;
    if (receiveNow) {
      const check = validatePayment(payMode, payAmount, totals.total);
      if (!check.ok) {
        setPayError(t(check.reason === "amount_required" ? "po.new.pay.err_required" : "po.new.pay.err_too_high"));
        return;
      }
      payment = check.payment;
    }
    setPayError(null);
    setSaving(true);
    const res = ops
      ? await ops.createPurchaseOrder({
          supplierId,
          expectedDeliveryDate: expectedDate || null,
          notes,
          receiveNow,
          payment,
          items: linesRef.current.map((l) => ({ productId: l.productId, quantity: l.quantity, costPrice: l.costPrice })),
        })
      : ({ success: false, code: "not_ready" } as never);
    setSaving(false);
    if (!res.success) {
      toast({ variant: "destructive", title: t("po.new.err.save_failed"), description: failureText(t, res) });
      return;
    }
    try { localStorage.removeItem(draftKey(supplierId)); } catch { /* ignore */ }
    loadedFor.current = null;
    toast({ title: receiveNow ? t("po.new.saved_received") : t("po.new.saved"), description: receiveNow ? undefined : t("po.new.saved_desc") });
    router.push(`/suppliers/${supplierId}`);
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  // ── Keys: search box (F2) and save (Ctrl/Cmd+S) by default, changeable in Settings > Keyboard shortcuts. ──
  useShortcut("po_focus_search", () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  });
  useShortcut("po_save", () => void saveRef.current());

  // A scanner burst that lost focus goes back to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && isScannerChar(e.key) && !isTypingTarget(e.target) && !document.querySelector('[role="dialog"]')) {
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A supplier made from this screen is chosen at once (it appears in the live list).
  useEffect(() => {
    const before = knownBeforeNew.current;
    if (!before) return;
    const created = suppliers.find((x) => !before.has(x.id));
    if (created) {
      knownBeforeNew.current = null;
      setSupplierId(created.id);
    }
  }, [suppliers]);

  const paymentBlock = (
    <PoPaymentBlock
      supplierName={supplier?.name ?? ""}
      owed={supplier?.balance ?? 0}
      total={totals.total}
      mode={payMode}
      amount={payAmount}
      amountError={payError}
      onMode={(m) => { setPayMode(m); setPayError(null); }}
      onAmount={(a) => { setPayAmount(a); setPayError(null); }}
    />
  );

  return (
    <div className="p-4 pb-28 md:p-6 lg:pb-6">
      <PoHeader
        suppliers={suppliers}
        supplier={supplier}
        onSupplier={setSupplierId}
        onNewSupplier={() => { knownBeforeNew.current = new Set(suppliers.map((x) => x.id)); setSupplierSheet(true); }}
        usualCount={finder.usual.length}
        lastOrderAt={lastOrderAt}
        expectedDate={expectedDate}
        onExpectedDate={setExpectedDate}
        receiveNow={receiveNow}
        onReceiveNow={setReceiveNow}
        draftAt={draftAt}
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
        <PoFinder
          supplierName={supplier?.name ?? ""}
          hasSupplier={!!supplierId}
          canCreate={canCreate}
          inputRef={inputRef}
          query={query}
          onQuery={(v) => { setQuery(v); setCursor(0); }}
          onEnter={onSearchEnter}
          onKeyDown={onSearchKeyDown}
          source={source}
          onSource={(s) => { setSource(s); setCursor(0); focusSearch(); }}
          usual={finder.usual}
          low={finder.low}
          items={items}
          selected={selected}
          loading={finder.loading}
          failed={finder.failed}
          libraryOffline={finder.libraryOffline}
          notice={scanner.notice}
          onDismissNotice={() => { scanner.setNotice(null); focusSearch(); }}
          libraryBusy={libraryBusy}
          onAddLibrary={addLibrary}
          onAddProduct={(p) => { addProduct(p); focusSearch(); }}
          onPickLibrary={(hit) => addItem({ kind: "library", hit })}
          onAddUsual={(p) => { addProduct(p); focusSearch(); }}
          onAddAllUsual={() => { finder.usual.forEach((p) => addProduct(p)); focusSearch(); }}
        />
        <PoOrderPanel
          lines={lines}
          totals={totals}
          flashId={flashId}
          notes={notes}
          onNotes={setNotes}
          receiveNow={receiveNow}
          payment={paymentBlock}
          saving={saving}
          canSave={!!supplierId && lines.length > 0}
          onQuantity={(id, q) => { commit(updateLine(linesRef.current, id, { quantity: q })); setTouchedId(id); }}
          onCost={(id, c) => commit(updateLine(linesRef.current, id, { costPrice: c }))}
          onRemove={(id) => { commit(linesRef.current.filter((l) => l.productId !== id)); focusSearch(); }}
          onTouch={setTouchedId}
          onClear={reset}
          onSave={save}
        />
      </div>

      <PoQuickCreateSheet key={scanner.createCode ?? "none"} code={scanner.createCode} busy={createBusy} onCreate={quickCreate} onClose={() => { scanner.setCreateCode(null); focusSearch(); }} />
      <SupplierSheet
        isOpen={supplierSheet}
        onOpenChange={(o) => {
          setSupplierSheet(o);
          if (!o) window.setTimeout(() => { knownBeforeNew.current = null; }, 1500);
        }}
        supplier={null}
      />
    </div>
  );
}
