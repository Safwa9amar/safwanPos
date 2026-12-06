"use client";

import { AlertTriangle, Check, Factory, Loader2, ShoppingCart, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { discardInvoiceScan, saveInvoiceScan } from "@/app/purchases/scan/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  isScanError,
  type DuplicateRef,
  type InvoiceScan,
  type SaveResult,
  type ScanActionError,
} from "@/lib/blink/types/invoice-scan";
import { readCostBasis, writeCostBasis } from "@/lib/invoice-scan/cost-basis";
import { tvaRatePercent, printedBasis, type CostBasis } from "@/lib/invoice-scan/math";
import {
  buildSaveBody,
  initReview,
  reviewCounts,
  reviewTotal,
  saveBlockers,
  type ReviewLine,
  type ReviewState,
  type SupplierOption,
} from "@/lib/invoice-scan/review";
import { formatNumber } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DonePanel, type LabelItem } from "./done-panel";
import { PaymentBlock } from "./payment-block";
import { ScanErrorBanner } from "./scan-error";
import { ScanLinesTable } from "./scan-lines-table";
import { ScanPhotoViewer, type ViewerRegion } from "./scan-photo-viewer";
import { Segmented } from "./segmented";

const NEW_SUPPLIER = "__new__";
type HeaderField = "supplier" | "invoice_number" | "invoice_date" | "totals";

export function InvoiceScanReview({
  scan,
  suppliers,
  preselectSupplierId,
}: {
  scan: InvoiceScan;
  suppliers: SupplierOption[];
  preselectSupplierId?: string | null;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  // Saving changes stock and costs on the server in one transaction (and reads the scan the AI made there): online only.
  const online = useCanActOnline();
  const [state, setState] = useState<ReviewState>(() =>
    initReview(scan, { suppliers, preselectSupplierId, costBasis: "ttc" })
  );
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ScanActionError | null>(null);
  const [duplicate, setDuplicate] = useState<DuplicateRef | null>(null);
  const [result, setResult] = useState<{ result: SaveResult; labels: LabelItem[] } | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);

  // The remembered HT/TTC choice is per device: read it after hydration.
  useEffect(() => {
    const stored = readCostBasis();
    setState((s) => (s.costBasis === stored ? s : { ...s, costBasis: stored }));
  }, []);

  const update = (patch: Partial<ReviewState>) => setState((s) => ({ ...s, ...patch }));
  const setLines = (fn: (lines: ReviewLine[]) => ReviewLine[]) => setState((s) => ({ ...s, lines: fn(s.lines) }));

  const total = reviewTotal(scan, state);
  const blockers = saveBlockers(scan, state);
  const counts = reviewCounts(state);
  const rate = tvaRatePercent(scan.header);
  const printed = printedBasis(scan);

  const regions = useMemo<ViewerRegion[]>(() => {
    const out: ViewerRegion[] = [];
    for (const l of state.lines) if (l.box) out.push({ id: `line:${l.key}`, box: l.box });
    for (const [field, box] of Object.entries(scan.header.boxes)) {
      if (box) out.push({ id: `header:${field}`, box });
    }
    return out;
  }, [state.lines, scan.header.boxes]);

  const existingId = state.supplier.mode === "existing" ? state.supplier.id : null;
  const chosenSupplier = existingId ? suppliers.find((s) => s.id === existingId) ?? null : null;
  const supplierName =
    state.supplier.mode === "new"
      ? state.supplier.name
      : chosenSupplier?.name ?? scan.supplier_match?.name ?? scan.header.supplier_name ?? "";
  const balanceBefore =
    existingId
      ? chosenSupplier?.balance ??
        (scan.supplier_match?.supplier_id === existingId ? scan.supplier_match.balance : 0)
      : 0;

  const hover = (field: HeaderField) => ({
    onMouseEnter: () => scan.header.boxes[field] && setHoverId(`header:${field}`),
    onMouseLeave: () => setHoverId(null),
  });
  const hoverRing = (field: HeaderField) => hoverId === `header:${field}` && "ring-2 ring-primary rounded-md";

  const setBasis = (b: CostBasis) => {
    writeCostBasis(b);
    update({ costBasis: b });
  };

  const submit = async (force = false) => {
    if (saving) return;
    const next = force ? { ...state, forceDuplicate: true } : state;
    if (force) setState(next);
    setSaving(true);
    setSaveError(null);
    setDuplicate(null);
    try {
      const res = await saveInvoiceScan(scan.id, buildSaveBody(scan, next));
      if (isScanError(res)) {
        if (res.code === "duplicate_invoice" && res.duplicate) setDuplicate(res.duplicate);
        else setSaveError(res);
        return;
      }
      setResult({
        result: res.result,
        labels: next.lines.map((l) => ({
          id: l.product?.type === "existing" ? l.product.id : null,
          title: l.product?.title ?? l.rawName,
        })),
      });
      window.scrollTo({ top: 0 });
    } catch {
      setSaveError({ error: "", code: "network" });
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    await discardInvoiceScan(scan.id);
    router.push("/purchases");
  };

  if (result) return <div className="p-4 md:p-6"><DonePanel result={result.result} labelItems={result.labels} /></div>;

  if (scan.status !== "ready") {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6">
        {scan.status === "failed" ? (
          <ScanErrorBanner code="ai_failed" message={scan.error ?? undefined} />
        ) : (
          <Card className="p-4 text-sm">{t(`invoice_scan.status_page.${scan.status}`)}</Card>
        )}
        <Button asChild variant="outline">
          <Link href="/purchases">{t("invoice_scan.back_to_purchases")}</Link>
        </Button>
      </div>
    );
  }

  const blockerText = blockers.length > 0 ? t(`invoice_scan.blockers.${blockers[0]}`) : null;
  const dupLink =
    scan.checks.duplicate?.kind === "supplier" && state.supplier.mode === "existing"
      ? `/suppliers/${encodeURIComponent(state.supplier.id)}?po=${encodeURIComponent(scan.checks.duplicate.id)}`
      : "/purchases";

  return (
    <div className="space-y-4 p-4 md:p-6">
      {!online && <OfflineNote messageKey="storesArea.scan.offline_note" />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{t("invoice_scan.review.title")}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="border-success/40 bg-success/10 text-success">
              <Check className="me-1 h-3 w-3" />
              {t("invoice_scan.review.n_matched", { n: formatNumber(counts.matched, language) })}
            </Badge>
            {counts.check > 0 && (
              <Badge variant="outline" className="border-warning bg-warning/10">
                <AlertTriangle className="me-1 h-3 w-3" />
                {t("invoice_scan.review.n_check", { n: formatNumber(counts.check, language) })}
              </Badge>
            )}
            {counts.created > 0 && (
              <Badge variant="outline" className="border-primary/40 text-primary">
                {t("invoice_scan.review.n_new", { n: formatNumber(counts.created, language) })}
              </Badge>
            )}
            {!scan.ocr_used && <span className="text-xs text-muted-foreground">{t("invoice_scan.review.ai_only")}</span>}
          </div>
        </div>
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={!online} onClick={() => setDiscardOpen(true)}>
          <Trash2 className="me-2 h-4 w-4" />
          {t("invoice_scan.review.discard")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(280px,0.8fr)_1.7fr]">
        <div className="lg:sticky lg:top-20 lg:h-[calc(100vh-7rem)]">
          <ScanPhotoViewer pages={scan.pages} regions={regions} activeId={hoverId} onHover={setHoverId} />
        </div>

        <div className="min-w-0 space-y-4">
          {/* Save as */}
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Label className="text-sm font-semibold">{t("invoice_scan.save_as.label")}</Label>
              <Segmented
                value={state.kind}
                onChange={(kind) => update({ kind })}
                label={t("invoice_scan.save_as.label")}
                options={[
                  {
                    value: "supplier",
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <Factory className="h-4 w-4" />
                        {t("invoice_scan.save_as.supplier")}
                      </span>
                    ),
                  },
                  {
                    value: "direct",
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <ShoppingCart className="h-4 w-4" />
                        {t("invoice_scan.save_as.direct")}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {state.kind === "supplier"
                ? scan.supplier_match || preselectSupplierId
                  ? t("invoice_scan.save_as.hint_supplier_matched")
                  : t("invoice_scan.save_as.hint_supplier")
                : t("invoice_scan.save_as.hint_direct")}
            </p>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className={cn("space-y-1.5 md:col-span-1", hoverRing("supplier"))} {...hover("supplier")}>
                {state.kind === "supplier" ? (
                  <>
                    <Label>{t("invoice_scan.fields.supplier")}</Label>
                    <Select
                      value={state.supplier.mode === "existing" ? state.supplier.id : state.supplier.mode === "new" ? NEW_SUPPLIER : ""}
                      onValueChange={(v) =>
                        update({
                          supplier:
                            v === NEW_SUPPLIER
                              ? {
                                  mode: "new",
                                  name: scan.header.supplier_name ?? state.vendorName,
                                  phone: scan.header.supplier_phone ?? "",
                                  taxId: scan.header.supplier_tax_id ?? "",
                                }
                              : { mode: "existing", id: v },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("invoice_scan.fields.supplier_pick")} />
                      </SelectTrigger>
                      <SelectContent>
                        {suppliers.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                        <SelectItem value={NEW_SUPPLIER}>{t("invoice_scan.fields.supplier_new")}</SelectItem>
                      </SelectContent>
                    </Select>
                    {scan.supplier_match && state.supplier.mode === "existing" && state.supplier.id === scan.supplier_match.supplier_id && (
                      <p className="text-xs text-success">
                        {t("invoice_scan.fields.matched_by", { by: t(`invoice_scan.match_by.${scan.supplier_match.by}`) })}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <Label>{t("invoice_scan.fields.bought_from")}</Label>
                    <Input value={state.vendorName} onChange={(e) => update({ vendorName: e.target.value })} />
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={() =>
                        update({
                          kind: "supplier",
                          supplier: {
                            mode: "new",
                            name: state.vendorName || scan.header.supplier_name || "",
                            phone: scan.header.supplier_phone ?? "",
                            taxId: scan.header.supplier_tax_id ?? "",
                          },
                        })
                      }
                    >
                      {t("invoice_scan.fields.save_as_supplier")}
                    </Button>
                  </>
                )}
              </div>
              <div className={cn("space-y-1.5", hoverRing("invoice_number"))} {...hover("invoice_number")}>
                <Label>{t("invoice_scan.fields.invoice_no")}</Label>
                <Input dir="ltr" value={state.invoiceNumber} onChange={(e) => update({ invoiceNumber: e.target.value })} />
              </div>
              <div className={cn("space-y-1.5", hoverRing("invoice_date"))} {...hover("invoice_date")}>
                <Label>{t("invoice_scan.fields.invoice_date")}</Label>
                <Input type="date" dir="ltr" value={state.invoiceDate} onChange={(e) => update({ invoiceDate: e.target.value })} />
              </div>
            </div>

            {state.kind === "supplier" && state.supplier.mode === "new" && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-dashed p-3 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>{t("invoice_scan.fields.new_supplier_name")}</Label>
                  <Input
                    value={state.supplier.name}
                    onChange={(e) => update({ supplier: { ...(state.supplier as Extract<typeof state.supplier, { mode: "new" }>), name: e.target.value } })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("invoice_scan.fields.new_supplier_phone")}</Label>
                  <Input
                    dir="ltr"
                    value={state.supplier.phone}
                    onChange={(e) => update({ supplier: { ...(state.supplier as Extract<typeof state.supplier, { mode: "new" }>), phone: e.target.value } })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("invoice_scan.fields.new_supplier_tax")}</Label>
                  <Input
                    dir="ltr"
                    value={state.supplier.taxId}
                    onChange={(e) => update({ supplier: { ...(state.supplier as Extract<typeof state.supplier, { mode: "new" }>), taxId: e.target.value } })}
                  />
                </div>
              </div>
            )}

            {/* Checks */}
            <div className={cn("space-y-2 text-sm", hoverRing("totals"))} {...hover("totals")}>
              {scan.checks.lines_match_total === true && (
                <p className="flex items-center gap-2 text-success">
                  <Check className="h-4 w-4" />
                  {t("invoice_scan.checks.totals_ok", { total: formatCurrency(scan.checks.lines_total) })}
                </p>
              )}
              {scan.checks.lines_match_total === false && (
                <label className="flex items-start gap-2 rounded-lg border border-warning bg-warning/10 p-2">
                  <Checkbox
                    checked={state.totalsConfirmed}
                    onCheckedChange={(c) => update({ totalsConfirmed: c === true })}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium">{t("invoice_scan.checks.totals_bad")}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t("invoice_scan.checks.totals_bad_detail", {
                        lines: formatCurrency(scan.checks.lines_total),
                        invoice: formatCurrency(scan.header.total_ht ?? scan.header.total_ttc ?? 0),
                      })}
                    </span>
                    <span className="block text-xs">{t("invoice_scan.checks.totals_confirm")}</span>
                  </span>
                </label>
              )}
              {scan.checks.duplicate ? (
                <label className="flex items-start gap-2 rounded-lg border border-warning bg-warning/10 p-2">
                  <Checkbox
                    checked={state.forceDuplicate}
                    onCheckedChange={(c) => update({ forceDuplicate: c === true })}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium">
                      {t("invoice_scan.checks.duplicate", {
                        no: scan.checks.duplicate.invoice_number,
                        date: scan.checks.duplicate.date,
                      })}
                    </span>{" "}
                    <Link href={dupLink} className="text-primary underline" target="_blank">
                      {t("invoice_scan.checks.duplicate_view")}
                    </Link>
                    <span className="block text-xs">{t("invoice_scan.checks.duplicate_confirm")}</span>
                  </span>
                </label>
              ) : (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Check className="h-4 w-4" />
                  {t("invoice_scan.checks.not_duplicate")}
                </p>
              )}
            </div>
          </Card>

          {/* Cost basis + update cost */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Label className="text-sm font-semibold">{t("invoice_scan.cost.label")}</Label>
              <Segmented
                value={state.costBasis}
                onChange={setBasis}
                label={t("invoice_scan.cost.label")}
                options={[
                  { value: "ht", label: t("invoice_scan.cost.ht") },
                  { value: "ttc", label: t("invoice_scan.cost.ttc") },
                ]}
              />
              <span className="text-xs text-muted-foreground">
                {rate > 0
                  ? t("invoice_scan.cost.note_rate", {
                      printed: t(`invoice_scan.cost.${printed}`),
                      rate: formatNumber(rate, language, { maximumFractionDigits: 2 }),
                    })
                  : t("invoice_scan.cost.note_no_rate")}
              </span>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={state.updateCost} onCheckedChange={(c) => update({ updateCost: c })} />
              {t("invoice_scan.cost.update")}
            </label>
          </div>

          <ScanLinesTable scan={scan} state={state} onLines={setLines} hoverId={hoverId} onHover={setHoverId} />

          <PaymentBlock
            state={state}
            total={total}
            balanceBefore={balanceBefore}
            supplierName={supplierName || t("invoice_scan.fields.supplier")}
            onChange={update}
          />

          {saveError && <ScanErrorBanner code={saveError.code} message={saveError.error} />}

          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-xs text-muted-foreground">
                {t("invoice_scan.footer.total", { basis: t(`invoice_scan.cost.${state.costBasis}`) })}
              </p>
              <p className="text-xl font-extrabold tabular-nums">{formatCurrency(total)}</p>
            </div>
            <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:items-end">
              <Button size="lg" disabled={blockers.length > 0 || saving || !online} onClick={() => submit(false)}>
                {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {saving ? t("invoice_scan.footer.saving") : t("invoice_scan.footer.save")}
              </Button>
              <p className="max-w-xs text-xs sm:text-end text-muted-foreground">
                {blockerText ?? t("invoice_scan.footer.photo_kept")}
              </p>
            </div>
          </Card>
        </div>
      </div>

      {/* 409 duplicate_invoice from the server: show the earlier purchase, offer to save anyway. */}
      <AlertDialog open={!!duplicate} onOpenChange={(o) => !o && setDuplicate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("invoice_scan.duplicate_dialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {duplicate &&
                t("invoice_scan.duplicate_dialog.body", { no: duplicate.invoice_number, date: duplicate.date })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("invoice_scan.duplicate_dialog.cancel")}</AlertDialogCancel>
            {duplicate && (
              <Button asChild variant="outline">
                <Link
                  target="_blank"
                  href={
                    duplicate.kind === "supplier" && state.supplier.mode === "existing"
                      ? `/suppliers/${encodeURIComponent(state.supplier.id)}?po=${encodeURIComponent(duplicate.id)}`
                      : "/purchases"
                  }
                >
                  {t("invoice_scan.duplicate_dialog.view")}
                </Link>
              </Button>
            )}
            <AlertDialogAction onClick={() => submit(true)}>{t("invoice_scan.duplicate_dialog.save_anyway")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("invoice_scan.discard_dialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("invoice_scan.discard_dialog.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("invoice_scan.discard_dialog.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={discard}>{t("invoice_scan.discard_dialog.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
