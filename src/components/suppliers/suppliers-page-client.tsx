"use client";

import { useShortcut } from "@/hooks/use-shortcuts";
import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PlusCircle, Search } from "lucide-react";

import type { Supplier } from "@/lib/blink/types/suppliers";
import type { SuppliersOverview } from "@/lib/offline/supplier-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OnlineOnly } from "@/components/offline/online-only";
import { ScanInvoiceButton } from "@/components/invoice-scan/scan-invoice-button";
import { useCurrency } from "@/hooks/use-currency";
import { useDeepLink } from "@/hooks/use-deep-link";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { SupplierPaymentSheet } from "./supplier-payment-sheet";
import { SupplierSheet } from "./supplier-sheet";
import { SupplierTable } from "./supplier-table";
import { AnimatedNumber, formatCount } from "@/components/ui/animated-number";

interface SuppliersPageClientProps {
  initialSuppliers: Supplier[];
  overview: SuppliersOverview;
}

type Filter = "all" | "owed" | "settled" | "inactive";

const Stat = ({ label, value, extra, dot, hot }: { label: string; value: React.ReactNode; extra?: string; dot?: string; hot?: boolean }) => (
  <div className={cn("rounded-2xl border bg-card p-4", hot && "border-transparent bg-gradient-to-br from-primary to-[hsl(var(--primary-hover))] text-primary-foreground")}>
    <div className={cn("flex items-center gap-2 text-sm text-muted-foreground", hot && "text-primary-foreground/85")}>
      {dot && <span className={cn("h-2 w-2 rounded-full", dot)} />}
      {label}
    </div>
    <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-extrabold tabular-nums">
      <span className="whitespace-nowrap">{value}</span>
      {extra && <span className="min-w-0 break-words text-sm font-semibold text-muted-foreground">{extra}</span>}
    </div>
  </div>
);

export function SuppliersPageClient({ initialSuppliers, overview }: SuppliersPageClientProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { formatCurrency } = useCurrency();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [paying, setPaying] = useState<Supplier | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const handleAddSupplier = () => {
    setEditingSupplier(null);
    setIsSheetOpen(true);
  };

  useShortcut("suppliers_new", () => {
    if (!isSheetOpen) handleAddSupplier();
  });
  // `?new=1` (header "Create" menu, ⌘K) opens the new-supplier sheet.
  useDeepLink("new", () => handleAddSupplier());

  const handleEditSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setIsSheetOpen(true);
  };

  const onSheetClose = () => {
    setEditingSupplier(null);
    setIsSheetOpen(false);
  };

  const counts = useMemo(
    () => ({
      all: initialSuppliers.length,
      owed: initialSuppliers.filter((s) => s.balance > 0).length,
      settled: initialSuppliers.filter((s) => s.balance <= 0).length,
      inactive: initialSuppliers.filter((s) => s.status !== "ACTIVE").length,
    }),
    [initialSuppliers]
  );

  const q = searchTerm.trim().toLowerCase();
  const filteredSuppliers = initialSuppliers.filter((s) => {
    if (filter === "owed" && !(s.balance > 0)) return false;
    if (filter === "settled" && s.balance > 0) return false;
    if (filter === "inactive" && s.status === "ACTIVE") return false;
    if (!q) return true;
    return [s.name, s.contactName, s.email, s.phone, s.category].some((v) => v?.toLowerCase().includes(q));
  });

  const filters: Filter[] = ["all", "owed", "settled", "inactive"];

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl font-extrabold">{t("suppliers.r.title")}</h1>
          <p className="text-muted-foreground">{t("suppliers.r.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <OnlineOnly inline>
            <ScanInvoiceButton variant="outline" />
          </OnlineOnly>
          <Button onClick={handleAddSupplier}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("suppliers.add")}
            <ShortcutHint id="suppliers_new" tone="onPrimary" className="ms-2" />
          </Button>
        </div>
      </div>

      <div className="stagger stagger-scale grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat hot label={t("suppliers.r.totalOwed")} value={<AnimatedNumber value={overview.totalOwed} format={formatCurrency} duration={350} countUp />} />
        <Stat dot="bg-primary" label={t("suppliers.r.owedSuppliers")} value={<AnimatedNumber value={overview.owedCount} format={formatCount} duration={350} countUp />} extra={t("suppliers.r.ofCount", { count: initialSuppliers.length })} />
        <Stat dot="bg-blue-600" label={t("suppliers.r.monthPurchases")} value={<AnimatedNumber value={overview.monthPurchases} format={formatCurrency} duration={350} countUp />} />
        <Stat dot="bg-emerald-600" label={t("suppliers.r.monthPaid")} value={<AnimatedNumber value={overview.monthPaid} format={formatCurrency} duration={350} countUp />} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder={t("suppliers.searchPlaceholder")} className="border-transparent bg-muted/60 ps-9" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
        </div>
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted",
              filter === f && "border-foreground bg-foreground text-background hover:bg-foreground"
            )}
          >
            {t(`suppliers.r.filter.${f}`)} <span className="ms-1 opacity-70 tabular-nums">{counts[f]}</span>
          </button>
        ))}
      </div>

      <SupplierTable
        suppliers={filteredSuppliers}
        hasAny={initialSuppliers.length > 0}
        last={overview.last}
        onEdit={handleEditSupplier}
        onView={(id) => router.push(`/suppliers/${id}`)}
        onPay={setPaying}
        onOrder={(id) => router.push(`/suppliers/new-purchase-order?supplier=${id}`)}
      />

      <SupplierSheet isOpen={isSheetOpen} onOpenChange={onSheetClose} supplier={editingSupplier} />
      {paying && <SupplierPaymentSheet isOpen onOpenChange={(open) => !open && setPaying(null)} supplier={paying} payment={null} />}
    </div>
  );
}
