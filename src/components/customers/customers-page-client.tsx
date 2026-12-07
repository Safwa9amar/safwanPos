"use client";

import { useShortcut } from "@/hooks/use-shortcuts";
import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PlusCircle, Search } from "lucide-react";

import type { Customer } from "@/lib/blink/types/customers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { useDeepLink } from "@/hooks/use-deep-link";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { CustomerSheet } from "./customer-sheet";
import { CustomerTable } from "./customer-table";
import { PaymentSheet } from "./payment-sheet";
import { AnimatedNumber, formatCount } from "@/components/ui/animated-number";

interface CustomersPageClientProps {
  initialCustomers: Customer[];
  totalDebt: number;
}

type Filter = "all" | "owes" | "settled" | "limit";

/** Owes money and has used up the credit allowed (a limit of 0 means no credit at all). */
export const atLimit = (c: Pick<Customer, "balance" | "creditLimit">) => c.creditLimit !== null && c.balance > 0 && c.balance >= c.creditLimit;

const Stat = ({ label, value, extra, dot, hot }: { label: string; value: React.ReactNode; extra?: string; dot?: string; hot?: boolean }) => (
  <div className={cn("min-w-0 rounded-2xl border bg-card p-4", hot && "border-transparent bg-gradient-to-br from-primary to-[hsl(var(--primary-hover))] text-primary-foreground")}>
    <div className={cn("flex items-center gap-2 text-sm text-muted-foreground", hot && "text-primary-foreground/85")}>
      {dot && <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />}
      <span className="min-w-0 break-words">{label}</span>
    </div>
    <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-extrabold tabular-nums">
      <span className="whitespace-nowrap">{value}</span>
      {extra && <span className="min-w-0 break-words text-sm font-semibold text-muted-foreground">{extra}</span>}
    </div>
  </div>
);

export function CustomersPageClient({ initialCustomers, totalDebt }: CustomersPageClientProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [collecting, setCollecting] = useState<Customer | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const handleAddCustomer = () => {
    setEditingCustomer(null);
    setIsSheetOpen(true);
  };

  const handleEditCustomer = (customer: Customer) => {
    setEditingCustomer(customer);
    setIsSheetOpen(true);
  };

  useShortcut("customers_new", () => {
    if (!isSheetOpen) handleAddCustomer();
  });
  // Search palette "New customer" (/customers?new=1)
  useDeepLink("new", () => handleAddCustomer());

  const onSheetClose = () => {
    setEditingCustomer(null);
    setIsSheetOpen(false);
  };

  const summary = useMemo(() => {
    const owing = initialCustomers.filter((c) => c.balance > 0);
    const top = owing.reduce<Customer | null>((m, c) => (!m || c.balance > m.balance ? c : m), null);
    return {
      counts: { all: initialCustomers.length, owes: owing.length, settled: initialCustomers.length - owing.length, limit: initialCustomers.filter(atLimit).length },
      top,
    };
  }, [initialCustomers]);

  const q = searchTerm.trim().toLowerCase();
  const shown = initialCustomers.filter((c) => {
    if (filter === "owes" && !(c.balance > 0)) return false;
    if (filter === "settled" && c.balance > 0) return false;
    if (filter === "limit" && !atLimit(c)) return false;
    if (!q) return true;
    return [c.name, c.phone, c.email, c.address].some((v) => v?.toLowerCase().includes(q));
  });
  // "Owes" and "limit reached" read best with the largest debt first.
  const customers = filter === "owes" || filter === "limit" ? [...shown].sort((a, b) => b.balance - a.balance) : shown;

  const filters: Filter[] = ["all", "owes", "settled", "limit"];

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl font-extrabold">{t("customers.r.title")}</h1>
          <p className="text-muted-foreground">{t("customers.r.subtitle")}</p>
        </div>
        <Button onClick={handleAddCustomer}>
          <PlusCircle className="me-2 h-4 w-4" />
          {t("customers.add")}
          <ShortcutHint id="customers_new" tone="onPrimary" className="ms-2" />
        </Button>
      </div>

      <div className="stagger stagger-scale grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat hot label={t("customers.r.totalOwed")} value={<AnimatedNumber value={totalDebt} format={formatCurrency} duration={350} countUp />} />
        <Stat dot="bg-primary" label={t("customers.r.owing")} value={<AnimatedNumber value={summary.counts.owes} format={formatCount} duration={350} countUp />} extra={t("customers.r.ofCount", { count: summary.counts.all })} />
        <Stat dot="bg-amber-500" label={t("customers.r.limitReached")} value={<AnimatedNumber value={summary.counts.limit} format={formatCount} duration={350} countUp />} />
        <Stat dot="bg-blue-600" label={t("customers.r.largest")} value={summary.top ? formatCurrency(summary.top.balance) : "—"} extra={summary.top?.name} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder={t("customers.r.search")} className="border-transparent bg-muted/60 ps-9" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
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
            {t(`customers.r.filter.${f}`)} <span className="ms-1 tabular-nums opacity-70">{summary.counts[f]}</span>
          </button>
        ))}
      </div>

      <CustomerTable
        customers={customers}
        hasAny={initialCustomers.length > 0}
        onEdit={handleEditCustomer}
        onView={(id) => router.push(`/customers/${id}`)}
        onCollect={setCollecting}
      />

      <CustomerSheet isOpen={isSheetOpen} onOpenChange={onSheetClose} customer={editingCustomer} />
      {collecting && <PaymentSheet isOpen onOpenChange={(open) => !open && setCollecting(null)} customer={collecting} />}
    </div>
  );
}
