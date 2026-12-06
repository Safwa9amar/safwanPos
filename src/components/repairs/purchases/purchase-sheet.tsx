"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, Loader2, Plus, ScanLine, Trash2 } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { compressImage } from "@/lib/compress-image";
import { roundMoney, sumMoney } from "@/lib/money";
import { ticketLabel } from "@/lib/offline/repairs-data";
import { toDateInputValue } from "@/lib/debt-aging";
import { scanPartReceipt } from "@/app/repairs/purchases/scan-action";
import type { ReceiptScan } from "@/lib/blink/types/repairs";
import { OnlineOnly } from "@/components/offline/online-only";
import { useRepairWrites } from "@/hooks/use-repair-writes";
import type { PurchasesWire as PartPurchaseList } from "@/lib/offline/repairs-data";

const NEW_STORE = "__new__";
const NO_JOB = "__none__";

interface ItemRow {
  key: number;
  description: string;
  quantity: string;
  unitCost: string;
  repairJobId: string;
  unitPrice: string;
}

interface PurchaseSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  stores: PartPurchaseList["stores"];
  openJobs: PartPurchaseList["openJobs"];
  /** Preselect this job on the first item (from a job page link). */
  initialJobId?: string;
  /** Open the camera straight away. */
  startWithScan?: boolean;
}

let rowKey = 0;
const emptyRow = (repairJobId = ""): ItemRow => ({
  key: ++rowKey,
  description: "",
  quantity: "1",
  unitCost: "",
  repairJobId,
  unitPrice: "",
});

const num = (value: string) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function PurchaseSheet({
  isOpen,
  onOpenChange,
  stores,
  openJobs,
  initialJobId,
  startWithScan,
}: PurchaseSheetProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const writes = useRepairWrites();
  const fileRef = useRef<HTMLInputElement>(null);

  const [supplierId, setSupplierId] = useState<string>(stores.length ? "" : NEW_STORE);
  const [newStoreName, setNewStoreName] = useState("");
  const [newStorePhone, setNewStorePhone] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => toDateInputValue(new Date()));
  const [amountPaid, setAmountPaid] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ItemRow[]>(() => [emptyRow(initialJobId)]);
  const [image, setImage] = useState<string | null>(null);
  const [scan, setScan] = useState<ReceiptScan | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Opening from "Scan receipt" goes straight to the camera / file picker.
  useEffect(() => {
    if (isOpen && startWithScan) {
      const id = window.setTimeout(() => fileRef.current?.click(), 150);
      return () => window.clearTimeout(id);
    }
  }, [isOpen, startWithScan]);

  const total = sumMoney(items.map((i) => num(i.quantity) * num(i.unitCost)));
  const paid = roundMoney(num(amountPaid));
  const owed = roundMoney(total - paid);

  const updateItem = (key: number, patch: Partial<ItemRow>) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const applyScan = (result: ReceiptScan) => {
    if (result.storeName) {
      const match = stores.find(
        (s) => s.name.trim().toLowerCase() === result.storeName!.trim().toLowerCase()
      );
      if (match) {
        setSupplierId(match.id);
      } else {
        setSupplierId(NEW_STORE);
        setNewStoreName(result.storeName);
        setNewStorePhone(result.storePhone ?? "");
      }
    }
    if (result.receiptNumber) setReceiptNumber(result.receiptNumber);
    if (result.date && /^\d{4}-\d{2}-\d{2}$/.test(result.date)) setPurchaseDate(result.date);
    if (result.items.length) {
      // Keep a job chosen before scanning on the first scanned line.
      const firstJob = items[0]?.repairJobId ?? "";
      setItems(
        result.items.map((item, index) => ({
          ...emptyRow(index === 0 ? firstJob : ""),
          description: item.description,
          quantity: String(item.quantity || 1),
          unitCost: String(item.unitPrice ?? ""),
        }))
      );
    }
    setAmountPaid(result.amountPaid !== null ? String(result.amountPaid) : "");
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    setIsScanning(true);
    try {
      const dataUrl = await compressImage(file);
      setImage(dataUrl);
      const result = await scanPartReceipt(dataUrl);
      if ("error" in result) {
        setScanError(result.error);
        setScan(null);
      } else {
        setScan(result.scan);
        applyScan(result.scan);
      }
    } catch (error) {
      setScanError(error instanceof Error ? error.message : t("repairPurchases.scanFailed"));
    } finally {
      setIsScanning(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const reset = () => {
    setSupplierId(stores.length ? "" : NEW_STORE);
    setNewStoreName("");
    setNewStorePhone("");
    setReceiptNumber("");
    setPurchaseDate(toDateInputValue(new Date()));
    setAmountPaid("");
    setNotes("");
    setItems([emptyRow(initialJobId)]);
    setImage(null);
    setScan(null);
    setScanError(null);
  };

  const close = (open: boolean) => {
    if (!open && !isSaving) reset();
    onOpenChange(open);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supplierId) {
      toast({ variant: "destructive", title: t("repairPurchases.pickStore") });
      return;
    }
    setIsSaving(true);
    const result = await writes.createPurchase(
      {
        supplierId: supplierId === NEW_STORE ? undefined : supplierId,
        newStoreName: supplierId === NEW_STORE ? newStoreName : undefined,
        newStorePhone: supplierId === NEW_STORE ? newStorePhone : undefined,
        receiptNumber,
        purchaseDate,
        amountPaid: paid,
        notes,
        items: items.map((i) => ({
          description: i.description,
          quantity: num(i.quantity),
          unitCost: num(i.unitCost),
          repairJobId: i.repairJobId || undefined,
          unitPrice: i.repairJobId && i.unitPrice !== "" ? num(i.unitPrice) : undefined,
        })),
        image: image ?? undefined,
        scanData: scan ?? undefined,
      },
      stores
    );
    setIsSaving(false);
    if (!result.success) {
      toast({ variant: "destructive", title: t("repairPurchases.saveFailed"), description: result.error });
      return;
    }
    // A queued purchase cannot keep a receipt photo past the size cap: say so plainly (the photo is not saved, the rest is).
    const photoDropped = (result as { photoDropped?: boolean }).photoDropped === true;
    toast(
      photoDropped
        ? { variant: "destructive", title: t("repairs.offline.savedTitle"), description: `${t("repairs.offline.savedBody")} ${t("repairs.offline.photoDropped")}` }
        : result.queued
          ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") }
          : { title: t("repairPurchases.saved") }
    );
    reset();
    onOpenChange(false);
  };

  return (
    <Sheet open={isOpen} onOpenChange={close}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-5">
          <SheetHeader>
            <SheetTitle>{t("repairPurchases.sheetTitle")}</SheetTitle>
            <SheetDescription>{t("repairPurchases.sheetDescription")}</SheetDescription>
          </SheetHeader>

          {/* Receipt photo and scan: a photo and the AI read need internet. */}
          <OnlineOnly>
          <div className="rounded-md border border-dashed p-3 space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()} disabled={isScanning}>
                {isScanning ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Camera className="me-2 h-4 w-4" />}
                {isScanning
                  ? t("repairPurchases.scanning")
                  : image
                    ? t("repairPurchases.retakePhoto")
                    : t("repairPurchases.scanReceipt")}
              </Button>
              <p className="text-xs text-muted-foreground flex-1 min-w-[12rem]">{t("repairPurchases.scanHint")}</p>
            </div>
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt={t("repairPurchases.receiptPhoto")} className="max-h-56 rounded border object-contain" />
            )}
            {scan && (
              <div className="flex gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-sm text-amber-700 dark:text-amber-400">
                <ScanLine className="h-4 w-4 shrink-0 mt-0.5" />
                <p>{t("repairPurchases.checkScanned")}</p>
              </div>
            )}
            {scanError && (
              <div className="flex gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>{scanError} {t("repairPurchases.enterManually")}</p>
              </div>
            )}
          </div>
          </OnlineOnly>

          {/* Store */}
          <div className="space-y-2">
            <Label>{t("repairPurchases.store")}</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger>
                <SelectValue placeholder={t("repairPurchases.pickStore")} />
              </SelectTrigger>
              <SelectContent>
                {stores.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                    {s.balance > 0 ? ` · ${t("repairPurchases.youOwe", { amount: formatCurrency(s.balance) })}` : ""}
                  </SelectItem>
                ))}
                <SelectItem value={NEW_STORE}>+ {t("repairPurchases.newStore")}</SelectItem>
              </SelectContent>
            </Select>
            {supplierId === NEW_STORE && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  required
                  placeholder={t("repairPurchases.storeName")}
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                />
                <Input
                  placeholder={t("repairPurchases.storePhone")}
                  value={newStorePhone}
                  onChange={(e) => setNewStorePhone(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="receipt-number">{t("repairPurchases.receiptNumber")}</Label>
              <Input id="receipt-number" value={receiptNumber} onChange={(e) => setReceiptNumber(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="purchase-date">{t("repairPurchases.date")}</Label>
              <Input id="purchase-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </div>
          </div>

          <Separator />

          {/* Items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>{t("repairPurchases.items")}</Label>
              <Button type="button" variant="outline" size="sm" onClick={() => setItems((rows) => [...rows, emptyRow()])}>
                <Plus className="me-1 h-4 w-4" />
                {t("repairPurchases.addItem")}
              </Button>
            </div>
            {items.map((item, index) => (
              <div key={item.key} className="rounded-md border p-3 space-y-3">
                <div className="flex gap-2">
                  <Input
                    required
                    placeholder={t("repairPurchases.itemDescription")}
                    value={item.description}
                    onChange={(e) => updateItem(item.key, { description: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={items.length === 1}
                    aria-label={t("repairPurchases.removeItem")}
                    onClick={() => setItems((rows) => rows.filter((r) => r.key !== item.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor={`qty-${item.key}`}>{t("repairPurchases.quantity")}</Label>
                    <Input
                      id={`qty-${item.key}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      required
                      value={item.quantity}
                      onChange={(e) => updateItem(item.key, { quantity: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor={`cost-${item.key}`}>{t("repairPurchases.unitCost")}</Label>
                    <Input
                      id={`cost-${item.key}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      required
                      value={item.unitCost}
                      onChange={(e) => updateItem(item.key, { unitCost: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <Label className="text-xs">{t("repairPurchases.lineTotal")}</Label>
                    <p className="h-10 flex items-center font-medium tabular-nums">
                      {formatCurrency(roundMoney(num(item.quantity) * num(item.unitCost)))}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("repairPurchases.fitToJob")}</Label>
                    <Select
                      value={item.repairJobId || NO_JOB}
                      onValueChange={(v) => updateItem(item.key, { repairJobId: v === NO_JOB ? "" : v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_JOB}>{t("repairPurchases.noJob")}</SelectItem>
                        {openJobs.map((job) => (
                          <SelectItem key={job.id} value={job.id}>
                            {ticketLabel(job)} · {job.deviceModel} · {job.customerName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {item.repairJobId && (
                    <div className="space-y-1">
                      <Label className="text-xs" htmlFor={`price-${item.key}`}>{t("repairPurchases.chargeCustomer")}</Label>
                      <Input
                        id={`price-${item.key}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder={item.unitCost || "0.00"}
                        value={item.unitPrice}
                        onChange={(e) => updateItem(item.key, { unitPrice: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">{t("repairPurchases.chargeHint")}</p>
                    </div>
                  )}
                </div>
                {index === 0 && openJobs.length === 0 && (
                  <p className="text-xs text-muted-foreground">{t("repairPurchases.noOpenJobs")}</p>
                )}
              </div>
            ))}
          </div>

          <Separator />

          {/* Totals */}
          <div className="space-y-3">
            <div className="flex justify-between text-lg">
              <span className="text-muted-foreground">{t("repairPurchases.total")}</span>
              <span className="font-bold tabular-nums">{formatCurrency(total)}</span>
            </div>
            <div className="space-y-2">
              <Label htmlFor="amount-paid">{t("repairPurchases.amountPaid")}</Label>
              <div className="flex gap-2">
                <Input
                  id="amount-paid"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                />
                <Button type="button" variant="outline" onClick={() => setAmountPaid(String(total))}>
                  {t("repairPurchases.paidInFull")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t("repairPurchases.amountPaidHint")}</p>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("repairPurchases.owedToStore")}</span>
              <span className={owed > 0 ? "font-semibold text-destructive tabular-nums" : "tabular-nums"}>
                {formatCurrency(Math.max(0, owed))}
              </span>
            </div>
            {paid > total && (
              <p className="text-sm text-destructive">{t("repairPurchases.paidTooMuch")}</p>
            )}
            <div className="space-y-2">
              <Label htmlFor="purchase-notes">{t("repairPurchases.notes")}</Label>
              <Textarea id="purchase-notes" maxLength={190} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>

          <SheetFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={isSaving}>
              {t("pos.cancelButton")}
            </Button>
            <Button type="submit" disabled={isSaving || isScanning || paid > total}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairPurchases.save")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
