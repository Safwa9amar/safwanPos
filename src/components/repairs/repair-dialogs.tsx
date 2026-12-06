"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, ChevronsUpDown, Loader2 } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { useRepairWrites, type WriteResult } from "@/hooks/use-repair-writes";
import { cn } from "@/lib/utils";
import { roundMoney } from "@/lib/money";
import { defaultDueDate, toDateInputValue } from "@/lib/debt-aging";
import { ticketLabel, type RepairDetailWire } from "@/lib/offline/repairs-data";
import type { RepairJobDetail } from "@/app/repairs/actions";

export interface StockProduct {
  id: string;
  name: string;
  price: number;
  stock: number;
  lastCost: number;
}

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

/** Shows the outcome of a write: its success title (or "Saved on this PC" when it is only waiting to be sent), or why it failed. */
function useResult() {
  const { toast } = useToast();
  const { t } = useTranslation();
  return (result: WriteResult<object>, successTitle: string, onDone?: () => void) => {
    if (result.success) {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: successTitle });
      onDone?.();
      return true;
    }
    toast({ variant: "destructive", title: t("repairs.saveFailed"), description: result.error });
    return false;
  };
}

const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

// ---------------------------------------------------------------------------

export function AddPartDialog({ open, onOpenChange, job, products }: DialogProps & { job: RepairDetailWire; products: StockProduct[] }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const handle = useResult();
  const writes = useRepairWrites();
  const [tab, setTab] = useState<"inventory" | "manual">(products.length ? "inventory" : "manual");
  const [product, setProduct] = useState<StockProduct | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [description, setDescription] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const close = () => {
    setProduct(null);
    setQuantity("1");
    setUnitPrice("");
    setDescription("");
    setUnitCost("");
    onOpenChange(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const result =
      tab === "inventory"
        ? await writes.addPart(job, {
            source: "inventory",
            productId: product?.id ?? "",
            description: product?.name ?? "",
            quantity: num(quantity),
            unitPrice: unitPrice === "" ? (product?.price ?? 0) : num(unitPrice),
            unitCost: product?.lastCost ?? 0,
            localStock: product?.stock,
          })
        : await writes.addPart(job, {
            source: "manual",
            description,
            quantity: num(quantity),
            unitCost: num(unitCost) || 0,
            unitPrice: num(unitPrice) || 0,
          });
    setIsSaving(false);
    handle(result, t("repairs.partAdded"), close);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("repairs.addPartTitle")}</DialogTitle>
          </DialogHeader>
          <Tabs value={tab} onValueChange={(v) => setTab(v as "inventory" | "manual")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="inventory" disabled={!products.length}>{t("repairs.fromInventory")}</TabsTrigger>
              <TabsTrigger value="manual">{t("repairs.otherPart")}</TabsTrigger>
            </TabsList>
            <TabsContent value="inventory" className="space-y-3 pt-2">
              <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" role="combobox" className="w-full justify-between font-normal">
                    {product ? product.name : t("repairs.selectProduct")}
                    <ChevronsUpDown className="h-4 w-4 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                  <Command>
                    <CommandInput placeholder={t("repairs.searchProduct")} />
                    <CommandList>
                      <CommandEmpty>{t("repairs.noCustomersFound")}</CommandEmpty>
                      <CommandGroup>
                        {products.map((p) => (
                          <CommandItem
                            key={p.id}
                            value={p.name}
                            onSelect={() => {
                              setProduct(p);
                              setUnitPrice(String(p.price));
                              setPickerOpen(false);
                            }}
                          >
                            <Check className={cn("me-2 h-4 w-4", product?.id === p.id ? "opacity-100" : "opacity-0")} />
                            <span className="flex-1">{p.name}</span>
                            <span className="text-xs text-muted-foreground">{t("repairs.inStock", { count: p.stock })}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              {product && (
                <p className="text-xs text-muted-foreground">
                  {product.lastCost > 0 && <>{t("repairs.unitCost")}: {formatCurrency(product.lastCost)} · </>}{t("repairs.inStock", { count: product.stock })}
                </p>
              )}
            </TabsContent>
            <TabsContent value="manual" className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="part-description">{t("repairs.partDescription")}</Label>
                <Input id="part-description" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="part-cost">{t("repairs.unitCost")}</Label>
                <Input id="part-cost" type="number" inputMode="decimal" min="0" step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
              </div>
            </TabsContent>
          </Tabs>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="part-qty">{t("repairs.qty")}</Label>
              <Input id="part-qty" type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="part-price">{t("repairs.unitPrice")}</Label>
              <Input id="part-price" type="number" inputMode="decimal" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={isSaving}>{t("repairs.cancel")}</Button>
            <Button type="submit" disabled={isSaving || (tab === "inventory" ? !product : !description.trim())}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.addPart")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function MethodTabs({ value, onChange }: { value: "CASH" | "CARD"; onChange: (v: "CASH" | "CARD") => void }) {
  const { t } = useTranslation();
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as "CASH" | "CARD")}>
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="CASH">{t("repairs.cash")}</TabsTrigger>
        <TabsTrigger value="CARD">{t("repairs.card")}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

export function DepositDialog({ open, onOpenChange, job }: DialogProps & { job: RepairDetailWire }) {
  const { t } = useTranslation();
  const handle = useResult();
  const writes = useRepairWrites();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const result = await writes.addDeposit(job, num(amount), method);
    setIsSaving(false);
    handle(result, t("repairs.depositAdded"), () => {
      setAmount("");
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("repairs.addDeposit")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="deposit-amount">{t("repairs.amount")}</Label>
            <Input id="deposit-amount" type="number" inputMode="decimal" min="0" step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <MethodTabs value={method} onChange={setMethod} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>{t("repairs.cancel")}</Button>
            <Button type="submit" disabled={isSaving || !(num(amount) > 0)}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function CollectDialog({ open, onOpenChange, job, wire }: DialogProps & { job: RepairJobDetail; wire: RepairDetailWire }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const writes = useRepairWrites();
  const owing = job.totals.balanceDue;
  const [amount, setAmount] = useState(owing > 0 ? String(owing) : "0");
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  const [dueDate, setDueDate] = useState(() => toDateInputValue(defaultDueDate(new Date())));
  const [isSaving, setIsSaving] = useState(false);

  const paidNow = owing > 0 ? Math.min(Math.max(num(amount) || 0, 0), owing) : 0;
  const credit = owing > 0 ? roundMoney(owing - paidNow) : 0;
  const customer = job.customer;
  const overLimit =
    credit > 0 &&
    customer?.creditLimit != null &&
    roundMoney(roundMoney(customer.balance) + credit) > roundMoney(customer.creditLimit);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const result = await writes.collect(wire, { amountNow: paidNow, method, dueDate: credit > 0 ? dueDate : undefined });
    setIsSaving(false);
    if (result.success) {
      toast(
        result.queued
          ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") }
          : { title: t("repairs.collected"), description: result.credit > 0 ? t("repairs.collectedWithCredit", { amount: formatCurrency(result.credit) }) : undefined }
      );
      onOpenChange(false);
    } else {
      toast({ variant: "destructive", title: t("repairs.saveFailed"), description: result.error });
    }
  };

  // Offline, the bill must be settled now: anything left on the customer's account has to be checked by Blink (credit limit) first.
  const creditBlocked = credit > 0 && !writes.online;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("repairs.collectTitle", { ticket: ticketLabel(job) })}</DialogTitle>
            <DialogDescription>{t("repairs.collectDescription")}</DialogDescription>
          </DialogHeader>
          {!writes.online && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{t("repairs.offline.collectHint")}</p>}

          <div className="space-y-1 rounded-md border p-3 text-sm">
            <Row label={t("repairs.total")} value={formatCurrency(job.totals.total)} />
            <Row label={t("repairs.paid")} value={formatCurrency(job.totals.paid)} />
            <Row label={t("repairs.balanceDue")} value={formatCurrency(Math.max(0, owing))} bold />
          </div>

          {owing < 0 ? (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              {t("repairs.refundNotice", { amount: formatCurrency(-owing) })}
            </p>
          ) : owing > 0 ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="collect-amount">{t("repairs.payNow")}</Label>
                  <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setAmount(String(owing))}>
                    {t("repairs.payInFull")}
                  </Button>
                </div>
                <Input id="collect-amount" type="number" inputMode="decimal" min="0" max={owing} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              {paidNow > 0 && <MethodTabs value={method} onChange={setMethod} />}
              {credit > 0 && (
                <div className="space-y-2 rounded-md border p-3">
                  <Row label={t("repairs.leftOnAccount")} value={formatCurrency(credit)} bold />
                  <div className="space-y-1.5">
                    <Label htmlFor="collect-due">{t("repairs.dueDate")}</Label>
                    <Input id="collect-due" type="date" min={toDateInputValue(new Date())} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                  </div>
                  {creditBlocked && (
                    <p className="flex gap-2 text-sm text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {t("repairs.offline.creditNeedsInternet")}
                    </p>
                  )}
                  {overLimit && customer && (
                    <p className="flex gap-2 text-sm text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {t("repairs.creditLimitWarning", { name: customer.name, limit: formatCurrency(customer.creditLimit!) })}
                    </p>
                  )}
                </div>
              )}
            </>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>{t("repairs.cancel")}</Button>
            <Button type="submit" disabled={isSaving || overLimit || creditBlocked || (credit > 0 && !customer)}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.collect")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={cn("flex justify-between", bold && "font-semibold")}>
      <span className={bold ? undefined : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function WarrantyDialog({ open, onOpenChange, job, wire }: DialogProps & { job: RepairJobDetail; wire: RepairDetailWire }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
  const writes = useRepairWrites();
  const [problem, setProblem] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const result = await writes.openWarranty(wire, problem);
    setIsSaving(false);
    if (result.success) {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: t("repairs.saveSuccess") });
      onOpenChange(false);
      router.push(`/repairs/${result.jobId}`);
    } else {
      toast({ variant: "destructive", title: t("repairs.saveFailed"), description: result.error });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("repairs.openWarrantyTitle")}</DialogTitle>
            <DialogDescription>{t("repairs.openWarrantyDescription", { ticket: ticketLabel(job) })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="warranty-problem">{t("repairs.reportedProblem")}</Label>
            <Input id="warranty-problem" autoFocus maxLength={190} value={problem} onChange={(e) => setProblem(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>{t("repairs.cancel")}</Button>
            <Button type="submit" disabled={isSaving || !problem.trim()}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.openWarranty")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function EditRepairSheet({ open, onOpenChange, job, wire }: DialogProps & { job: RepairJobDetail; wire: RepairDetailWire }) {
  const { t } = useTranslation();
  const handle = useResult();
  const writes = useRepairWrites();
  const initial = () => ({
    deviceModel: job.deviceModel,
    imei: job.imei ?? "",
    reportedProblem: job.reportedProblem,
    deviceCondition: job.deviceCondition ?? "",
    accessories: job.accessories ?? "",
    passcode: job.passcode ?? "",
    notes: job.notes ?? "",
    estimatedCost: job.estimatedCost == null ? "" : String(job.estimatedCost),
    laborCost: String(job.laborCost),
    discount: String(job.discount),
    boxNumber: job.boxNumber == null ? "" : String(job.boxNumber),
    warrantyDays: String(job.warrantyDays),
  });
  const [form, setForm] = useState(initial);
  const [isSaving, setIsSaving] = useState(false);
  const set = (key: keyof ReturnType<typeof initial>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const result = await writes.editTicket(wire, {
      ...form,
      estimatedCost: form.estimatedCost === "" ? null : Number(form.estimatedCost),
      laborCost: Number(form.laborCost || 0),
      discount: Number(form.discount || 0),
      boxNumber: form.boxNumber === "" ? null : Number(form.boxNumber),
      warrantyDays: Number(form.warrantyDays || 0),
    });
    setIsSaving(false);
    handle(result, t("repairs.saveSuccess"), () => onOpenChange(false));
  };

  const text = (key: keyof ReturnType<typeof initial>, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`edit-${key}`}>{label}</Label>
      <Input id={`edit-${key}`} value={form[key]} onChange={set(key)} {...props} />
    </div>
  );
  const moneyProps = { type: "number", inputMode: "decimal" as const, min: "0", step: "0.01" };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (o) setForm(initial()); onOpenChange(o); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{t("repairs.editTitle", { ticket: ticketLabel(job) })}</SheetTitle>
        </SheetHeader>
        {wire.partial && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{t("repairs.offline.editNeedsInternet")}</p>}
        <form onSubmit={submit} className="space-y-4 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {text("deviceModel", t("repairs.deviceModel"), { required: true })}
            {text("imei", t("repairs.imei"))}
          </div>
          {text("reportedProblem", t("repairs.reportedProblem"), { required: true, maxLength: 190 })}
          <div className="space-y-1.5">
            <Label htmlFor="edit-deviceCondition">{t("repairs.condition")}</Label>
            <Textarea id="edit-deviceCondition" rows={2} value={form.deviceCondition} onChange={set("deviceCondition")} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {text("accessories", t("repairs.accessories"))}
            {text("passcode", t("repairs.passcode"), { autoComplete: "off" })}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-notes">{t("repairs.notes")}</Label>
            <Textarea id="edit-notes" rows={2} value={form.notes} onChange={set("notes")} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {text("estimatedCost", t("repairs.estimate"), moneyProps)}
            {text("laborCost", t("repairs.laborCost"), moneyProps)}
            {text("discount", t("repairs.discount"), moneyProps)}
            {text("warrantyDays", t("repairs.warrantyDays"), { type: "number", min: "0", step: "1" })}
            {text("boxNumber", t("repairs.boxNumber"), { type: "number", min: "0", step: "1" })}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>{t("repairs.cancel")}</Button>
            <Button type="submit" disabled={isSaving || !!wire.partial}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.save")}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
