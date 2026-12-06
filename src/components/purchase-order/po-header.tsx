"use client";

import { Check, ChevronsUpDown, Plus, ScanLine } from "lucide-react";
import { useState } from "react";

import { InvoiceScanDialog } from "@/components/invoice-scan/invoice-scan-dialog";
import { useCanScanInvoices } from "@/components/invoice-scan/scan-invoice-button";
import { Segmented } from "@/components/invoice-scan/segmented";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { Supplier } from "@/lib/blink/types/suppliers";
import { toLocaleTag } from "@/lib/money";
import { cn } from "@/lib/utils";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

/** Top of the screen: title + draft state, supplier combobox, expected delivery, Receive later / Received now. */
export function PoHeader({
  suppliers,
  supplier,
  onSupplier,
  onNewSupplier,
  usualCount,
  lastOrderAt,
  expectedDate,
  onExpectedDate,
  receiveNow,
  onReceiveNow,
  draftAt,
}: {
  suppliers: Supplier[];
  supplier: Supplier | null;
  onSupplier: (id: string) => void;
  onNewSupplier: () => void;
  usualCount: number;
  lastOrderAt: Date | null;
  expectedDate: string;
  onExpectedDate: (v: string) => void;
  receiveNow: boolean;
  onReceiveNow: (v: boolean) => void;
  draftAt: Date | null;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const canScan = useCanScanInvoices();
  const [open, setOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const tag = toLocaleTag(language);

  const sub = supplier
    ? [
        supplier.balance > 0 ? t("po.new.supplier.you_owe", { amount: formatCurrency(supplier.balance) }) : null,
        lastOrderAt ? t("po.new.supplier.last_order", { date: lastOrderAt.toLocaleDateString(tag, { day: "2-digit", month: "2-digit" }) }) : null,
        usualCount > 0 ? t("po.new.supplier.usual_count", { count: usualCount }) : null,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{t("po.title")}</h1>
        <div className="flex-1" />
        {draftAt && (
          <span className="text-xs text-muted-foreground">
            {t("po.new.draft_saved", { time: draftAt.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit" }) })}
          </span>
        )}
        {canScan && (
          <Button variant="outline" onClick={() => setScanOpen(true)} disabled={!supplier}>
            <ScanLine className="me-2 h-4 w-4" />
            {t("po.new.scan_invoice_instead")}
          </Button>
        )}
      </div>
      <InvoiceScanDialog open={scanOpen} onOpenChange={setScanOpen} supplierId={supplier?.id} />

      <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border bg-card p-3 md:grid-cols-[1.6fr_1fr_1.2fr]">
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground">{t("po.new.supplier.label")}</Label>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button type="button" role="combobox" aria-expanded={open} className="flex min-h-[40px] w-full items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-start">
                {supplier ? (
                  <>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-extrabold text-primary">{initials(supplier.name)}</span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate">{supplier.name}</b>
                      {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                    </span>
                  </>
                ) : (
                  <span className="flex-1 text-muted-foreground">{t("po.new.supplier.placeholder")}</span>
                )}
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
              <Command>
                <CommandInput placeholder={t("po.new.supplier.search")} />
                <CommandList>
                  <CommandEmpty>{t("po.new.supplier.none")}</CommandEmpty>
                  <CommandGroup>
                    {suppliers.map((s) => (
                      <CommandItem key={s.id} value={`${s.name} ${s.phone}`} onSelect={() => { onSupplier(s.id); setOpen(false); }}>
                        <Check className={cn("me-2 h-4 w-4", supplier?.id === s.id ? "opacity-100" : "opacity-0")} />
                        <span className="flex-1 truncate">{s.name}</span>
                        {s.balance > 0 && <span className="ms-2 text-xs text-muted-foreground">{formatCurrency(s.balance)}</span>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  <CommandSeparator />
                  <CommandGroup>
                    <CommandItem onSelect={() => { setOpen(false); onNewSupplier(); }}>
                      <Plus className="me-2 h-4 w-4" />
                      {t("po.new.supplier.new")}
                    </CommandItem>
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        <div className="space-y-1">
          <Label htmlFor="po-expected" className="text-xs font-semibold text-muted-foreground">{t("po.expectedDelivery")}</Label>
          <Input id="po-expected" type="date" value={expectedDate} onChange={(e) => onExpectedDate(e.target.value)} className="h-10" />
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground">{t("po.new.stock_mode.label")}</Label>
          <Segmented
            value={receiveNow ? "now" : "later"}
            onChange={(v) => onReceiveNow(v === "now")}
            label={t("po.new.stock_mode.label")}
            className="flex w-full [&>button]:h-10 [&>button]:flex-1"
            options={[
              { value: "later", label: t("po.new.stock_mode.later") },
              { value: "now", label: t("po.new.stock_mode.now") },
            ]}
          />
        </div>
      </div>
    </>
  );
}
