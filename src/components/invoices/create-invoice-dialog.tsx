"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLiveQuery } from "dexie-react-hooks";
import * as z from "zod";
import { Ban, Download, FileText, Loader2, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { useInvoiceOfSale, useInvoiceOps, useShopProfile } from "@/hooks/use-invoices";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { usePermission } from "@/hooks/use-permission";
import { usePrintInvoice } from "@/hooks/use-print-invoice";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { paymentModeOf, saleNet, type InvoiceSale } from "@/lib/invoice/sale-source";
import { stampDuty, type StampSettings } from "@/lib/invoice/stamp-duty";
import { invoiceTotals } from "@/lib/invoice/totals";
import { PAYMENT_MODES, type InvoiceBuyer, type InvoicePaymentMode, type LocalInvoice } from "@/lib/invoice/types";
import { loadInvoicePaper, saveInvoicePaper, type InvoicePaper } from "@/lib/print/invoice-paper";
import { formatDateTime } from "@/lib/print/html";

const NONE = "__none__";

const FormSchema = z.object({
  customerId: z.string(),
  name: z.string().trim().min(1, "invoices.dialog.nameRequired").max(190),
  address: z.string().max(300),
  phone: z.string().max(40),
  nif: z.string().max(40),
  nis: z.string().max(40),
  rc: z.string().max(40),
  ai: z.string().max(40),
  saveToCustomer: z.boolean(),
  paymentMode: z.enum(PAYMENT_MODES),
  stamp: z.string().refine((s) => s.trim() === "" || (Number.isFinite(Number(s.replace(",", "."))) && Number(s.replace(",", ".")) >= 0), "invoices.dialog.stampInvalid"),
  note: z.string().max(500),
});
type FormValues = z.infer<typeof FormSchema>;

const buyerOf = (v: FormValues): InvoiceBuyer => ({ name: v.name, address: v.address, phone: v.phone, nif: v.nif, nis: v.nis, rc: v.rc, ai: v.ai });
const stampOf = (s: string) => (s.trim() === "" ? 0 : Math.round(Number(s.replace(",", ".")) * 100) / 100);
const stampSettings = (p: ReturnType<typeof useShopProfile>): Partial<StampSettings> | null =>
  p ? { stampMode: p.stampMode, stampRate: p.stampRate, stampMin: p.stampMin, stampMax: p.stampMax } : null;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sale to invoice (or whose invoice to show). */
  sale: InvoiceSale | null;
}

/** Makes the ONE invoice of a sale (works offline), or shows the one it has: reprint, PDF, edit the buyer details. */
export function CreateInvoiceDialog({ open, onOpenChange, sale }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const { db } = useSync();
  const ops = useInvoiceOps();
  const writes = useMoneyWrites();
  const shop = useShopProfile();
  const canSell = usePermission("till_sell");
  const existing = useInvoiceOfSale(open ? sale?.id : null);
  const { print, savePdf } = usePrintInvoice();
  const customersRaw = useLiveQuery(async () => (db && open ? (await db.customers.toArray()).sort((a, b) => a.name.localeCompare(b.name)) : []), [db, open]);
  const customers = useMemo(() => customersRaw ?? [], [customersRaw]);

  const [paper, setPaper] = useState<InvoicePaper>("A4");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const stampTouched = useRef(false);
  useEffect(() => setPaper(loadInvoicePaper()), []);

  const net = sale ? saleNet(sale) : 0;
  const totals = useMemo(() => invoiceTotals(net, shop), [net, shop]);

  const form = useForm<FormValues>({ resolver: zodResolver(FormSchema), defaultValues: emptyValues("", "cash") });
  const { register, handleSubmit, reset, setValue, watch, formState } = form;
  const customerId = watch("customerId");
  const paymentMode = watch("paymentMode");

  // Start the form when the dialog opens (or switches to edit): from the sale's customer, or from the invoice being edited.
  const startKey = `${open}:${sale?.id}:${existing === undefined ? "?" : existing?.id ?? "-"}:${editing}`;
  const startedFor = useRef("");
  useEffect(() => {
    if (!open || !sale || existing === undefined || shop === undefined || customersRaw === undefined || startedFor.current === startKey) return;
    if (existing && !editing) return;
    startedFor.current = startKey;
    stampTouched.current = !!existing;
    if (existing) {
      reset({ ...emptyValues(existing.customer.name, existing.payment_mode), customerId: existing.customer_id ?? NONE, address: existing.customer.address ?? "", phone: existing.customer.phone ?? "", nif: existing.customer.nif ?? "", nis: existing.customer.nis ?? "", rc: existing.customer.rc ?? "", ai: existing.customer.ai ?? "", stamp: String(existing.stamp), note: existing.note ?? "" });
      return;
    }
    const c = sale.customerId ? customers.find((x) => x.id === sale.customerId) : undefined;
    const mode = paymentModeOf(sale);
    reset({
      ...emptyValues(c?.name ?? sale.customer?.name ?? t("invoices.dialog.walkInName"), mode),
      customerId: sale.customerId ?? NONE,
      address: c?.address ?? "", phone: c?.phone ?? sale.customer?.phone ?? "", nif: c?.nif ?? "", nis: c?.nis ?? "", rc: c?.rc ?? "", ai: c?.ai ?? "",
      stamp: String(stampDuty(totals.ttc, mode, stampSettings(shop))),
    });
  }, [open, sale, existing, editing, startKey, customers, customersRaw, reset, t, shop, totals.ttc]);

  // The stamp follows the payment mode until the cashier types an amount.
  useEffect(() => {
    if (!stampTouched.current && shop !== undefined) setValue("stamp", String(stampDuty(totals.ttc, paymentMode, stampSettings(shop))));
  }, [paymentMode, totals.ttc, shop, setValue]);

  useEffect(() => {
    if (!open) {
      setEditing(false);
      startedFor.current = "";
    }
  }, [open]);

  const pickCustomer = (id: string) => {
    setValue("customerId", id);
    const c = customers.find((x) => x.id === id);
    if (!c) return;
    setValue("name", c.name);
    setValue("address", c.address ?? "");
    setValue("phone", c.phone ?? "");
    setValue("nif", c.nif ?? "");
    setValue("nis", c.nis ?? "");
    setValue("rc", c.rc ?? "");
    setValue("ai", c.ai ?? "");
  };

  const changePaper = (p: InvoicePaper) => {
    setPaper(p);
    saveInvoicePaper(p);
  };

  const errorText = (code: string) => (code === "offline_blocked" ? t("offline.blocked.error") : t(`invoices.dialog.err.${code}` as never, { defaultValue: t("errors.unknown") }));

  const saveBack = async (v: FormValues) => {
    if (v.saveToCustomer && v.customerId !== NONE) {
      await writes.saveCustomerLegalDetails(v.customerId, { address: v.address, nif: v.nif, nis: v.nis, rc: v.rc, ai: v.ai });
    }
  };

  const submitCreate = async (v: FormValues) => {
    if (!sale || !ops) return;
    setBusy(true);
    try {
      const r = await ops.create({
        saleId: sale.id,
        saleCancelled: !!sale.cancelledAt,
        customerId: v.customerId === NONE ? null : v.customerId,
        customer: buyerOf(v),
        paymentMode: v.paymentMode,
        stamp: stampOf(v.stamp),
        totals,
        note: v.note,
      });
      if (!r.success) {
        toast({ variant: "destructive", title: t("invoices.dialog.createFailed"), description: errorText(r.code) });
        return;
      }
      await saveBack(v);
      toast({ title: t("invoices.dialog.created", { number: r.invoice.number }) });
      onOpenChange(false);
      await print({ invoice: r.invoice, sale, shop: shop ?? null, paper });
    } catch (e) {
      console.error("Failed to create or print the invoice:", e);
      toast({ variant: "destructive", title: t("invoices.dialog.createFailed") });
    } finally {
      setBusy(false);
    }
  };

  const submitEdit = async (v: FormValues) => {
    if (!existing || !ops) return;
    setBusy(true);
    try {
      const r = await ops.update(existing.id, {
        customer: buyerOf(v),
        customerId: v.customerId === NONE ? null : v.customerId,
        paymentMode: v.paymentMode,
        stamp: stampOf(v.stamp),
        note: v.note,
      });
      if (!r.success) {
        toast({ variant: "destructive", title: t("invoices.dialog.updateFailed"), description: errorText(r.code) });
        return;
      }
      await saveBack(v);
      toast({ title: t("invoices.dialog.updated") });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const run = async (kind: "print" | "pdf", invoice: LocalInvoice) => {
    if (!sale) return;
    setBusy(true);
    try {
      await (kind === "print" ? print : savePdf)({ invoice, sale, shop: shop ?? null, paper });
    } catch (e) {
      console.error("Failed to print the invoice:", e);
      toast({ variant: "destructive", title: t("invoices.dialog.printFailed") });
    } finally {
      setBusy(false);
    }
  };

  if (!sale) return null;
  const loading = existing === undefined || shop === undefined;
  const showForm = !loading && (!existing || editing) && (!sale.cancelledAt || !!existing);
  const cancelledNoInvoice = !loading && !existing && !!sale.cancelledAt;

  const paperPicker = (
    <div className="flex items-center gap-2">
      <Label htmlFor="invoice-paper" className="shrink-0">{t("invoices.dialog.paper")}</Label>
      <Select value={paper} onValueChange={(v) => changePaper(v as InvoicePaper)}>
        <SelectTrigger id="invoice-paper" className="w-24"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="A4">A4</SelectItem><SelectItem value="A5">A5</SelectItem></SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />{existing ? t("invoices.dialog.existingTitle") : t("invoices.dialog.createTitle")}</DialogTitle>
          <DialogDescription>
            {t("history.saleDetailTitle")} <bdi>#{sale.receiptNo}</bdi> · <bdi>{formatCurrency(net)}</bdi>
          </DialogDescription>
        </DialogHeader>

        {loading && <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" /></div>}

        {sale.cancelledAt && (
          <div role="status" className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm font-semibold text-destructive">
            <Ban className="h-4 w-4" />{cancelledNoInvoice ? t("invoices.dialog.cancelledNoNew") : t("invoices.cancelledSale")}
          </div>
        )}

        {!loading && existing && !editing && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{t("invoices.number")}: <bdi dir="ltr">{existing.number}</bdi></span>
              <span className="text-muted-foreground"><bdi dir="ltr">{formatDateTime(existing.issued_at, false)}</bdi></span>
            </div>
            <div className="rounded-md border p-3">
              <div className="font-semibold"><bdi>{existing.customer.name}</bdi></div>
              {existing.customer.address && <div>{existing.customer.address}</div>}
              {existing.customer.phone && <div><bdi dir="ltr">{existing.customer.phone}</bdi></div>}
              {(["nif", "nis", "rc", "ai"] as const).map((k) => existing.customer[k] && <div key={k}>{k.toUpperCase()}: <bdi dir="ltr">{existing.customer[k]}</bdi></div>)}
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <span>{t(`invoices.mode.${existing.payment_mode}` as never)}</span>
              <span className="tabular-nums font-semibold">{formatCurrency(existing.totals.ttc + existing.stamp)}</span>
            </div>
            {paperPicker}
          </div>
        )}

        {showForm && (
          <form id="invoice-form" onSubmit={handleSubmit(existing ? submitEdit : submitCreate)} className="space-y-3">
            <div className="space-y-1">
              <Label>{t("invoices.dialog.pickCustomer")}</Label>
              <Select value={customerId} onValueChange={(v) => (v === NONE ? setValue("customerId", NONE) : pickCustomer(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("invoices.dialog.typeName")}</SelectItem>
                  {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="iv-name">{t("invoices.dialog.buyerName")}</Label>
              <Input id="iv-name" {...register("name")} />
              {formState.errors.name && <p className="text-sm text-destructive">{t("invoices.dialog.nameRequired")}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="iv-address">{t("customers.address")}</Label><Input id="iv-address" {...register("address")} /></div>
              <div className="space-y-1"><Label htmlFor="iv-phone">{t("customers.phone")}</Label><Input id="iv-phone" dir="ltr" {...register("phone")} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["nif", "nis", "rc", "ai"] as const).map((k) => (
                <div key={k} className="space-y-1"><Label htmlFor={`iv-${k}`}>{t(`customers.${k}`)}</Label><Input id={`iv-${k}`} dir="ltr" maxLength={40} {...register(k)} /></div>
              ))}
            </div>
            {customerId !== NONE && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={watch("saveToCustomer")} onCheckedChange={(c) => setValue("saveToCustomer", c === true)} />
                {t("invoices.dialog.saveToCustomer")}
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("invoices.paymentMode")}</Label>
                <Select value={paymentMode} onValueChange={(v) => setValue("paymentMode", v as InvoicePaymentMode, { shouldDirty: true })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PAYMENT_MODES.map((m) => <SelectItem key={m} value={m}>{t(`invoices.mode.${m}` as never)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="iv-stamp">{t("invoices.stamp")}</Label>
                <Input id="iv-stamp" inputMode="decimal" dir="ltr" className="tabular-nums" {...register("stamp", { onChange: () => (stampTouched.current = true) })} />
                {formState.errors.stamp && <p className="text-sm text-destructive">{t("invoices.dialog.stampInvalid")}</p>}
              </div>
            </div>
            <div className="space-y-1"><Label htmlFor="iv-note">{t("invoices.dialog.note")}</Label><Textarea id="iv-note" rows={2} {...register("note")} /></div>
            {!existing && paperPicker}
          </form>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={() => (editing ? setEditing(false) : onOpenChange(false))}>{t("history.close")}</Button>
          {!loading && existing && !editing && (
            <>
              {canSell && <Button type="button" variant="outline" onClick={() => setEditing(true)}>{t("invoices.dialog.editBuyer")}</Button>}
              <Button type="button" variant="outline" disabled={busy} onClick={() => run("pdf", existing)}>
                {busy ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Download className="me-2 h-4 w-4" />}{t("receipt.downloadPdfButton")}
              </Button>
              <Button type="button" disabled={busy} onClick={() => run("print", existing)}><Printer className="me-2 h-4 w-4" />{t("receipt.printButton")}</Button>
            </>
          )}
          {showForm && (canSell || !!existing) && (
            <Button type="submit" form="invoice-form" disabled={busy || !ops || !canSell}>
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {existing ? t("invoices.dialog.saveChanges") : t("invoices.dialog.createAndPrint")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function emptyValues(name: string, mode: string): FormValues {
  return { customerId: NONE, name, address: "", phone: "", nif: "", nis: "", rc: "", ai: "", saveToCustomer: false, paymentMode: mode as InvoicePaymentMode, stamp: "0", note: "" };
}
