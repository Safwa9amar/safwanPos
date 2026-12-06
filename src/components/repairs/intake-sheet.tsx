"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { useRepairWrites } from "@/hooks/use-repair-writes";
import type { IntakeCustomer } from "@/lib/offline/repairs-calls";

export type { IntakeCustomer };

const EMPTY = {
  customerName: "",
  customerPhone: "",
  deviceModel: "",
  imei: "",
  reportedProblem: "",
  deviceCondition: "",
  accessories: "",
  passcode: "",
  estimatedCost: "",
  laborCost: "",
  boxNumber: "",
  warrantyDays: "30",
  deposit: "",
};

/** Appends a preset to a comma-separated field, once. */
function appendPreset(current: string, preset: string) {
  const parts = current.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.includes(preset)) return current;
  return [...parts, preset].join(", ");
}

export function IntakeSheet({
  isOpen,
  onOpenChange,
  customers,
  pendingCustomers,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  customers: IntakeCustomer[];
  /** Customers made on this till and not yet sent: the server does not know their ids, so the ticket carries their name and phone. */
  pendingCustomers?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const writes = useRepairWrites();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [mode, setMode] = useState<"existing" | "new">(customers.length ? "existing" : "new");
  const [customer, setCustomer] = useState<IntakeCustomer | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [depositMethod, setDepositMethod] = useState<"CASH" | "CARD">("CASH");
  const [isSaving, setIsSaving] = useState(false);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const conditionPresets = t("repairs.conditionPresets").split(",");
  const accessoryPresets = t("repairs.accessoriesPresets").split(",");

  const reset = () => {
    setForm(EMPTY);
    setCustomer(null);
    setDepositMethod("CASH");
  };

  const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const unsent = mode === "existing" && customer ? pendingCustomers?.has(customer.id) : false;
    const known = mode === "existing" && customer && !unsent ? customer : null;
    const result = await writes.createTicket(
      {
        ...(known ? { customerId: known.id } : mode === "existing" && customer ? { customerName: customer.name, customerPhone: customer.phone ?? "" } : { customerName: form.customerName, customerPhone: form.customerPhone }),
        ...(unsent && customer ? { pendingCustomerId: customer.id } : {}),
        deviceModel: form.deviceModel,
        imei: form.imei,
        reportedProblem: form.reportedProblem,
        deviceCondition: form.deviceCondition,
        accessories: form.accessories,
        passcode: form.passcode,
        estimatedCost: num(form.estimatedCost),
        laborCost: num(form.laborCost),
        boxNumber: num(form.boxNumber),
        warrantyDays: num(form.warrantyDays) ?? 0,
        deposit: num(form.deposit) ?? 0,
        depositMethod,
      },
      known
    );
    setIsSaving(false);
    if (result.success) {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: t("repairs.saveSuccess") });
      reset();
      onOpenChange(false);
      router.push(`/repairs/${result.jobId}`);
    } else {
      toast({ variant: "destructive", title: t("repairs.saveFailed"), description: result.error });
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{t("repairs.intakeTitle")}</SheetTitle>
          <SheetDescription>{t("repairs.intakeDescription")}</SheetDescription>
        </SheetHeader>
        {!writes.online && (
          <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100" role="status">
            {t("repairs.offline.provisionalNote")}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 py-4">
          <section className="space-y-3">
            <Tabs value={mode} onValueChange={(v) => setMode(v as "existing" | "new")}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="existing" disabled={!customers.length}>{t("repairs.existingCustomer")}</TabsTrigger>
                <TabsTrigger value="new">{t("repairs.newCustomer")}</TabsTrigger>
              </TabsList>
            </Tabs>
            {mode === "existing" ? (
              <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
                    {customer ? `${customer.name}${customer.phone ? ` · ${customer.phone}` : ""}` : t("repairs.selectCustomer")}
                    <ChevronsUpDown className="h-4 w-4 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                  <Command>
                    <CommandInput placeholder={t("repairs.searchCustomer")} />
                    <CommandList>
                      <CommandEmpty>{t("repairs.noCustomersFound")}</CommandEmpty>
                      <CommandGroup>
                        {customers.map((c) => (
                          <CommandItem
                            key={c.id}
                            value={`${c.name} ${c.phone ?? ""}`}
                            onSelect={() => {
                              setCustomer(c);
                              setPickerOpen(false);
                            }}
                          >
                            <Check className={cn("me-2 h-4 w-4", customer?.id === c.id ? "opacity-100" : "opacity-0")} />
                            <span className="flex-1">{c.name}</span>
                            <span className="text-xs text-muted-foreground">{c.phone}</span>
                            {c.balance > 0 && (
                              <span className="ms-2 text-xs text-destructive">{formatCurrency(c.balance)}</span>
                            )}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label={t("repairs.customerName")} id="customerName">
                    <Input id="customerName" required value={form.customerName} onChange={set("customerName")} />
                  </Field>
                  <Field label={t("repairs.customerPhone")} id="customerPhone">
                    <Input id="customerPhone" type="tel" inputMode="tel" required value={form.customerPhone} onChange={set("customerPhone")} />
                  </Field>
                </div>
                <p className="text-xs text-muted-foreground">{t("repairs.customerMatchHint")}</p>
              </div>
            )}
          </section>

          <Separator />

          <section className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("repairs.deviceModel")} id="deviceModel">
                <Input id="deviceModel" required placeholder={t("repairs.deviceModelPlaceholder")} value={form.deviceModel} onChange={set("deviceModel")} />
              </Field>
              <Field label={t("repairs.imei")} id="imei">
                <Input id="imei" value={form.imei} onChange={set("imei")} />
              </Field>
            </div>
            <Field label={t("repairs.reportedProblem")} id="reportedProblem">
              <Input id="reportedProblem" required maxLength={190} placeholder={t("repairs.reportedProblemPlaceholder")} value={form.reportedProblem} onChange={set("reportedProblem")} />
            </Field>
            <Field label={t("repairs.condition")} id="deviceCondition">
              <Textarea id="deviceCondition" rows={2} placeholder={t("repairs.conditionPlaceholder")} value={form.deviceCondition} onChange={set("deviceCondition")} />
              <Presets presets={conditionPresets} onPick={(p) => setForm((f) => ({ ...f, deviceCondition: appendPreset(f.deviceCondition, p) }))} />
            </Field>
            <Field label={t("repairs.accessories")} id="accessories">
              <Input id="accessories" value={form.accessories} onChange={set("accessories")} />
              <Presets presets={accessoryPresets} onPick={(p) => setForm((f) => ({ ...f, accessories: appendPreset(f.accessories, p) }))} />
            </Field>
            <Field label={t("repairs.passcode")} id="passcode" hint={t("repairs.passcodeHint")}>
              <Input id="passcode" autoComplete="off" value={form.passcode} onChange={set("passcode")} />
            </Field>
          </section>

          <Separator />

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label={t("repairs.estimate")} id="estimatedCost">
              <Input id="estimatedCost" type="number" inputMode="decimal" min="0" step="0.01" value={form.estimatedCost} onChange={set("estimatedCost")} />
            </Field>
            <Field label={t("repairs.laborCost")} id="laborCost">
              <Input id="laborCost" type="number" inputMode="decimal" min="0" step="0.01" value={form.laborCost} onChange={set("laborCost")} />
            </Field>
            <Field label={t("repairs.warrantyDays")} id="warrantyDays">
              <Input id="warrantyDays" type="number" inputMode="numeric" min="0" step="1" value={form.warrantyDays} onChange={set("warrantyDays")} />
            </Field>
            <Field label={t("repairs.boxNumber")} id="boxNumber">
              <Input id="boxNumber" type="number" inputMode="numeric" min="0" step="1" value={form.boxNumber} onChange={set("boxNumber")} />
            </Field>
          </section>

          <section className="grid grid-cols-2 gap-3">
            <Field label={t("repairs.deposit")} id="deposit">
              <Input id="deposit" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={form.deposit} onChange={set("deposit")} />
            </Field>
            <div className="space-y-2">
              <Label>{t("repairs.method")}</Label>
              <Tabs value={depositMethod} onValueChange={(v) => setDepositMethod(v as "CASH" | "CARD")}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="CASH">{t("repairs.cash")}</TabsTrigger>
                  <TabsTrigger value="CARD">{t("repairs.card")}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </section>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              {t("repairs.cancel")}
            </Button>
            <Button type="submit" disabled={isSaving || (mode === "existing" && !customer)}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairs.create")}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Presets({ presets, onPick }: { presets: string[]; onPick: (preset: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {presets.map((preset) => (
        <button
          key={preset}
          type="button"
          onClick={() => onPick(preset)}
          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted"
        >
          <Plus className="h-3 w-3" />
          {preset}
        </button>
      ))}
    </div>
  );
}
