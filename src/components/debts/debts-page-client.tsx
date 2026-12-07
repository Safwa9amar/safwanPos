"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format, formatDistanceToNowStrict } from "date-fns";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, DollarSign, Eye, Search, Truck } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { AGING_BUCKETS, type AgingBucket } from "@/lib/debt-aging";
import type { CustomerDebtRow, DebtsOverview } from "@/lib/offline/customer-ledger";
import { PaymentSheet } from "../customers/payment-sheet";
import { ReminderMenu } from "./reminder-menu";

const BUCKET_STYLES: Record<AgingBucket, string> = {
  current: "bg-emerald-500",
  days31to60: "bg-amber-400",
  days61to90: "bg-orange-500",
  over90: "bg-red-600",
};

export function DebtsPageClient({ overview }: { overview: DebtsOverview }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [query, setQuery] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [payingCustomer, setPayingCustomer] = useState<CustomerDebtRow | null>(null);

  const customers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return overview.customers.filter(
      (c) =>
        (!overdueOnly || c.overdueAmount > 0) &&
        (!q || c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q))
    );
  }, [overview.customers, query, overdueOnly]);

  const suppliers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return overview.suppliers.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || (s.phone ?? "").includes(q)
    );
  }, [overview.suppliers, query]);

  const overdueCount = overview.customers.filter((c) => c.overdueAmount > 0).length;

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <SummaryCard
          icon={<ArrowDownLeft className="h-4 w-4 text-muted-foreground" />}
          title={t("debts.owedToYou")}
          value={formatCurrency(overview.receivable)}
          hint={t("debts.customersCount", { count: overview.customers.length })}
        />
        <SummaryCard
          icon={<AlertTriangle className="h-4 w-4 text-destructive" />}
          title={t("debts.overdueTitle")}
          value={formatCurrency(overview.overdue)}
          valueClassName={overview.overdue > 0 ? "text-destructive" : undefined}
          hint={t("debts.customersCount", { count: overdueCount })}
        />
        <SummaryCard
          icon={<ArrowUpRight className="h-4 w-4 text-muted-foreground" />}
          title={t("debts.youOwe")}
          value={formatCurrency(overview.payable)}
          hint={t("debts.suppliersCount", { count: overview.suppliers.length })}
        />
      </div>

      {overview.receivable > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t("debts.agingTitle")}</CardTitle>
            <CardDescription>{t("debts.agingDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
              {AGING_BUCKETS.map((bucket) =>
                overview.buckets[bucket] > 0 ? (
                  <div
                    key={bucket}
                    className={cn("origin-left animate-grow-x rtl:origin-right", BUCKET_STYLES[bucket])}
                    style={{ width: `${(overview.buckets[bucket] / overview.receivable) * 100}%` }}
                    title={`${t(`debts.bucket.${bucket}`)}: ${formatCurrency(overview.buckets[bucket])}`}
                  />
                ) : null
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {AGING_BUCKETS.map((bucket) => (
                <div key={bucket} className="flex items-start gap-2">
                  <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-sm", BUCKET_STYLES[bucket])} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t(`debts.bucket.${bucket}`)}</p>
                    <p className="font-semibold tabular-nums">{formatCurrency(overview.buckets[bucket])}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="customers">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto">
            <TabsTrigger value="customers">
              {t("debts.customersTab")} ({overview.customers.length})
            </TabsTrigger>
            <TabsTrigger value="suppliers">
              {t("debts.suppliersTab")} ({overview.suppliers.length})
            </TabsTrigger>
          </TabsList>
          <div className="relative sm:w-64">
            <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="ps-8"
              placeholder={t("debts.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <TabsContent value="customers">
          <Card>
            <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>{t("debts.customersTitle")}</CardTitle>
                <CardDescription>{t("debts.customersDescription")}</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="overdue-only" checked={overdueOnly} onCheckedChange={setOverdueOnly} />
                <Label htmlFor="overdue-only" className="whitespace-nowrap">{t("debts.overdueOnly")}</Label>
              </div>
            </CardHeader>
            <CardContent>
              {customers.length === 0 ? (
                <p className="empty-text py-12 text-center text-muted-foreground">
                  {overview.customers.length === 0 ? t("debts.noCustomerDebts") : t("debts.noMatches")}
                </p>
              ) : (
                <>
                <ul className="divide-y rounded-md border md:hidden">
                  {customers.map((c) => {
                    const overLimit = c.creditLimit !== null && c.balance > c.creditLimit;
                    return (
                      <li key={c.id} className="space-y-3 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <Link href={`/customers/${c.id}`} className="min-w-0">
                            <p className="truncate font-medium">{c.name}</p>
                            <p className="text-xs text-muted-foreground">{c.phone || "—"}</p>
                          </Link>
                          <div className="shrink-0 text-end">
                            <p className="font-semibold tabular-nums">{formatCurrency(c.balance)}</p>
                            {c.overdueAmount > 0 && (
                              <p className="text-xs font-medium text-destructive tabular-nums">
                                {t("debts.overdueAmount", { amount: formatCurrency(c.overdueAmount) })}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>{t("debts.oldest")}: {t("debts.daysCount", { count: c.oldestAgeDays })}</span>
                          {c.nextDueDate && <span>{t("debts.nextDue")}: {format(new Date(c.nextDueDate), "d MMM")}</span>}
                          <span>{t("debts.lastPayment")}: {c.lastPaymentDate ? format(new Date(c.lastPaymentDate), "d MMM") : t("debts.never")}</span>
                          {c.lastRemindedAt && (
                            <span>{t("debts.remindedAgo", { when: formatDistanceToNowStrict(new Date(c.lastRemindedAt), { addSuffix: true }) })}</span>
                          )}
                          {overLimit && <Badge variant="destructive">{t("debts.overLimit")}</Badge>}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Button size="sm" onClick={() => setPayingCustomer(c)}>
                            <DollarSign className="me-1 h-4 w-4" />
                            {t("debts.recordPayment")}
                          </Button>
                          <ReminderMenu customer={c} shopName={overview.shopName} labelAlways />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("customers.name")}</TableHead>
                        <TableHead className="text-end">{t("customers.balance")}</TableHead>
                        <TableHead className="text-end">{t("debts.overdue")}</TableHead>
                        <TableHead>{t("debts.oldest")}</TableHead>
                        <TableHead>{t("debts.nextDue")}</TableHead>
                        <TableHead>{t("debts.lastPayment")}</TableHead>
                        <TableHead className="text-end">{t("inventory.actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {customers.map((c) => {
                        const overLimit = c.creditLimit !== null && c.balance > c.creditLimit;
                        return (
                          <TableRow key={c.id}>
                            <TableCell>
                              <Link href={`/customers/${c.id}`} className="font-medium hover:underline">
                                {c.name}
                              </Link>
                              <p className="text-xs text-muted-foreground">{c.phone || "—"}</p>
                              {c.lastRemindedAt && (
                                <p className="text-xs text-muted-foreground">
                                  {t("debts.remindedAgo", {
                                    when: formatDistanceToNowStrict(new Date(c.lastRemindedAt), { addSuffix: true }),
                                  })}
                                </p>
                              )}
                            </TableCell>
                            <TableCell className="text-end font-semibold tabular-nums">
                              {formatCurrency(c.balance)}
                              {overLimit && (
                                <Badge variant="destructive" className="ms-2">{t("debts.overLimit")}</Badge>
                              )}
                            </TableCell>
                            <TableCell className={cn("text-end tabular-nums", c.overdueAmount > 0 ? "font-semibold text-destructive" : "text-muted-foreground")}>
                              {c.overdueAmount > 0 ? formatCurrency(c.overdueAmount) : "—"}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {t("debts.daysCount", { count: c.oldestAgeDays })}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {c.nextDueDate ? format(new Date(c.nextDueDate), "PP") : "—"}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-muted-foreground">
                              {c.lastPaymentDate ? format(new Date(c.lastPaymentDate), "PP") : t("debts.never")}
                            </TableCell>
                            <TableCell>
                              <div className="flex justify-end gap-2">
                                <Button size="sm" onClick={() => setPayingCustomer(c)}>
                                  <DollarSign className="h-4 w-4 sm:me-1" />
                                  <span className="hidden sm:inline">{t("debts.recordPayment")}</span>
                                </Button>
                                <ReminderMenu customer={c} shopName={overview.shopName} />
                                <Button size="sm" variant="ghost" asChild>
                                  <Link href={`/customers/${c.id}`} aria-label={t("actions.view")}>
                                    <Eye className="h-4 w-4" />
                                  </Link>
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="suppliers">
          <Card>
            <CardHeader>
              <CardTitle>{t("debts.suppliersTitle")}</CardTitle>
              <CardDescription>{t("debts.suppliersDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              {suppliers.length === 0 ? (
                <p className="empty-text py-12 text-center text-muted-foreground">
                  {overview.suppliers.length === 0 ? t("debts.noSupplierDebts") : t("debts.noMatches")}
                </p>
              ) : (
                <>
                <ul className="divide-y rounded-md border md:hidden">
                  {suppliers.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{s.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {t("debts.lastPayment")}: {s.lastPaymentDate ? format(new Date(s.lastPaymentDate), "d MMM") : t("debts.never")}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-semibold tabular-nums">{formatCurrency(s.balance)}</span>
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/suppliers/${s.id}`}>{t("debts.paySupplier")}</Link>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("debts.supplier")}</TableHead>
                        <TableHead className="text-end">{t("debts.amountOwed")}</TableHead>
                        <TableHead>{t("debts.lastPayment")}</TableHead>
                        <TableHead className="text-end">{t("inventory.actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {suppliers.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell>
                            <p className="font-medium">{s.name}</p>
                            <p className="text-xs text-muted-foreground">{s.phone || "—"}</p>
                          </TableCell>
                          <TableCell className="text-end font-semibold tabular-nums">{formatCurrency(s.balance)}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {s.lastPaymentDate ? format(new Date(s.lastPaymentDate), "PP") : t("debts.never")}
                          </TableCell>
                          <TableCell className="text-end">
                            <Button size="sm" variant="outline" asChild>
                              <Link href={`/suppliers/${s.id}`}>
                                <Truck className="me-1 h-4 w-4" />
                                {t("debts.paySupplier")}
                              </Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {payingCustomer && (
        <PaymentSheet
          key={payingCustomer.id}
          isOpen
          onOpenChange={(open) => { if (!open) setPayingCustomer(null); }}
          customer={payingCustomer}
        />
      )}
    </div>
  );
}

function SummaryCard({
  icon,
  title,
  value,
  hint,
  valueClassName,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  hint: string;
  valueClassName?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-1 sm:p-6 sm:pb-2">
        <CardTitle className="text-xs font-medium sm:text-sm">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
        <div className={cn("text-xl sm:text-2xl font-bold tabular-nums", valueClassName)}>{value}</div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
