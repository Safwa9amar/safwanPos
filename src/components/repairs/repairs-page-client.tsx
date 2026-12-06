"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDeepLink } from "@/hooks/use-deep-link";
import Link from "next/link";
import { format, isSameMonth } from "date-fns";
import { BellRing, ChartColumn, CheckCircle2, Loader2, PackageSearch, PlusCircle, Search, ShieldCheck, Wallet, Wrench } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRepairJob, getRepairJobs } from "@/app/repairs/actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { useListRowOverrides, useRepairForms, useRepairRefs } from "@/hooks/use-repair-local";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import {
  REPAIRS_LIST_KEY,
  REPAIRS_MIN_ROLE,
  hydrateListRow,
  isProvisional,
  matchesTicketQuery,
  repairItemKey,
  ticketLabel,
  ticketQuery,
  toDetailWire,
  toListData,
  type RepairListData,
} from "@/lib/offline/repairs-data";
import { ensureOk } from "@/lib/offline/snapshots";
import { sumMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { REPAIR_STATUSES, isOpenStatus, parseTicketQuery } from "@/lib/repairs";
import type { RepairJobListItem } from "@/app/repairs/actions";
import { RepairStatusBadge } from "./status-badge";
import { IntakeSheet } from "./intake-sheet";

type Filter = "OPEN" | "ALL" | (typeof REPAIR_STATUSES)[number];

/** Open tickets first (staff work on these), newest first: the order their detail is saved in for offline use. */
const prefetchOrder = (data: RepairListData) =>
  [...data.rows]
    .sort((a, b) => Number(isOpenStatus(b.status)) - Number(isOpenStatus(a.status)) || (a.createdAt < b.createdAt ? 1 : -1))
    .map((r) => ({ key: repairItemKey(r.id), load: async () => toDetailWire(ensureOk(await getRepairJob(r.id)).job) }));

export function RepairsPageClient() {
  const list = useSnapshot<RepairListData>(REPAIRS_LIST_KEY, async () => toListData(ensureOk(await getRepairJobs()).jobs), { minRole: REPAIRS_MIN_ROLE, prefetch: prefetchOrder });
  const { customers, pendingCustomers } = useRepairForms();
  const refs = useRepairRefs();
  const overrides = useListRowOverrides();
  const jobs = useMemo(() => (list.data?.rows ?? []).map((r) => hydrateListRow(overrides.get(r.id) ?? r)), [list.data, overrides]);
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [query, setQuery] = useState("");
  const [isIntakeOpen, setIsIntakeOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // Search palette "New repair" (/repairs?new=1)
  useDeepLink("new", () => setIsIntakeOpen(true));

  // Focus the search box for a barcode scanner at the counter, but not on a
  // touch screen, where it would pop the keyboard up over the page.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  }, []);

  const counts = useMemo(() => {
    const byStatus: Record<string, number> = {};
    for (const job of jobs) byStatus[job.status] = (byStatus[job.status] ?? 0) + 1;
    return byStatus;
  }, [jobs]);

  const stats = useMemo(() => {
    const now = new Date();
    const open = jobs.filter((j) => isOpenStatus(j.status));
    const ready = jobs.filter((j) => j.status === "READY");
    const collectedThisMonth = jobs.filter(
      (j) => j.status === "COLLECTED" && j.collectedAt && isSameMonth(new Date(j.collectedAt), now)
    );
    return {
      open: open.length,
      ready: ready.length,
      readyNotNotified: ready.filter((j) => !j.notifiedAt).length,
      waitingParts: counts.WAITING_PARTS ?? 0,
      revenue: sumMoney(collectedThisMonth.map((j) => j.totals.total)),
      profit: sumMoney(collectedThisMonth.map((j) => j.totals.profit)),
    };
  }, [jobs, counts]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tq = ticketQuery(q, refs, parseTicketQuery);
    const digits = q.replace(/\D/g, "");
    return jobs.filter((job) => {
      if (q) {
        // A search looks through every job, whatever tab is selected, so an
        // old ticket or a warranty lookup is always found.
        return (
          matchesTicketQuery(job, tq) ||
          job.customerName.toLowerCase().includes(q) ||
          job.deviceModel.toLowerCase().includes(q) ||
          (job.imei ?? "").toLowerCase().includes(q) ||
          (digits.length >= 4 && job.customerPhone.replace(/\D/g, "").includes(digits))
        );
      }
      if (filter === "ALL") return true;
      if (filter === "OPEN") return isOpenStatus(job.status);
      return job.status === filter;
    });
  }, [jobs, filter, query, refs]);

  // A barcode scanner types the ticket and presses Enter: jump straight to it.
  const handleSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    const tq = ticketQuery(query.trim(), refs, parseTicketQuery);
    const match = jobs.find((j) => matchesTicketQuery(j, tq));
    if (match) router.push(`/repairs/${match.id}`);
  };

  const tabs: Filter[] = ["OPEN", ...REPAIR_STATUSES, "ALL"];

  if (list.loading) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!list.data) {
    return <div className="p-4 md:p-6">{list.error ? <p className="text-destructive">{list.error}</p> : <NotSavedYet onRetry={() => void list.refresh()} />}</div>;
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      <SavedDataNote savedAt={list.savedAt} fromCache={list.fromCache} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard icon={<Wrench className="h-4 w-4" />} title={t("repairs.stats.open")} value={String(stats.open)} />
        <StatCard
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
          title={t("repairs.stats.ready")}
          value={String(stats.ready)}
          hint={stats.readyNotNotified > 0 ? t("repairs.stats.readyNotNotified", { count: stats.readyNotNotified }) : undefined}
          hintClassName="text-amber-600"
        />
        <StatCard icon={<PackageSearch className="h-4 w-4" />} title={t("repairs.stats.waitingParts")} value={String(stats.waitingParts)} />
        <StatCard
          icon={<Wallet className="h-4 w-4" />}
          title={t("repairs.stats.revenue")}
          value={formatCurrency(stats.revenue)}
          hint={t("repairs.stats.profit", { amount: formatCurrency(stats.profit) })}
        />
      </div>

      <Card>
        <CardHeader className="gap-4 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{t("repairs.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("repairs.description")}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button variant="outline" asChild>
              <Link href="/repairs/stats">
                <ChartColumn className="me-2 h-4 w-4" />
                {t("repairs.statsLink")}
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/repairs/purchases">{t("sidebar.repair_purchases")}</Link>
            </Button>
            <Button className="col-span-2" onClick={() => setIsIntakeOpen(true)}>
              <PlusCircle className="me-2 h-4 w-4" />
              {t("repairs.add")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <Search className="absolute start-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="h-10 ps-9"
              placeholder={t("repairs.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKey}
              ref={searchRef}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("repairs.searchHint")}</p>
          </div>

          {!query && (
            <div className="-mx-1 overflow-x-auto px-1 pb-1">
              <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                <TabsList className="w-max">
                  {tabs.map((tab) => {
                    const count =
                      tab === "ALL" ? jobs.length : tab === "OPEN" ? stats.open : counts[tab] ?? 0;
                    return (
                      <TabsTrigger key={tab} value={tab} className="gap-1.5">
                        {tab === "OPEN" ? t("repairs.tabs.open") : tab === "ALL" ? t("repairs.tabs.all") : t(`repairs.statuses.${tab}`)}
                        <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{count}</span>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </Tabs>
            </div>
          )}

          {list.data.trimmed && (
            <p className="text-xs text-muted-foreground">{t("repairs.offline.listTrimmed", { count: jobs.filter((j) => !isOpenStatus(j.status)).length })}</p>
          )}

          {visible.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">
              {jobs.length === 0 ? t("repairs.noJobs") : t("repairs.noMatches")}
            </p>
          ) : (
            <>
              {/* Phones: one tappable card per job. */}
              <ul className="divide-y rounded-md border md:hidden">
                {visible.map((job) => (
                  <li key={job.id}>
                    <Link href={`/repairs/${job.id}`} className="block space-y-2 p-3 active:bg-muted">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-semibold">
                            {ticketLabel(job)}
                            {job.boxNumber !== null && (
                              <span className="ms-2 font-sans text-xs font-normal text-muted-foreground">
                                {t("repairs.boxNumber")} {job.boxNumber}
                              </span>
                            )}
                          </p>
                          <p className="truncate font-medium">{job.deviceModel}</p>
                          <p className="truncate text-sm text-muted-foreground">{job.reportedProblem}</p>
                        </div>
                        <JobAmount job={job} className="shrink-0 text-sm" />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">
                          {job.customerName} <span className="text-muted-foreground">· {job.customerPhone}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{format(new Date(job.createdAt), "d MMM")}</span>
                      </div>
                      <JobBadges job={job} />
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("repairs.ticket")}</TableHead>
                    <TableHead>{t("repairs.customer")}</TableHead>
                    <TableHead>{t("repairs.device")}</TableHead>
                    <TableHead className="hidden lg:table-cell">{t("repairs.received")}</TableHead>
                    <TableHead>{t("repairs.status")}</TableHead>
                    <TableHead className="text-end">{t("repairs.balanceDue")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((job) => (
                    <TableRow
                      key={job.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/repairs/${job.id}`)}
                    >
                      <TableCell className="whitespace-nowrap">
                        <Link href={`/repairs/${job.id}`} className="font-mono font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>
                          {ticketLabel(job)}
                        </Link>
                        {job.boxNumber !== null && (
                          <p className="text-xs text-muted-foreground">
                            {t("repairs.boxNumber")} {job.boxNumber}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{job.customerName}</p>
                        <p className="text-xs text-muted-foreground">{job.customerPhone}</p>
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <p className="font-medium">{job.deviceModel}</p>
                        <p className="truncate text-xs text-muted-foreground">{job.reportedProblem}</p>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                        {format(new Date(job.createdAt), "PP")}
                      </TableCell>
                      <TableCell>
                        <JobBadges job={job} />
                      </TableCell>
                      <TableCell className="text-end">
                        <JobAmount job={job} />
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

      <IntakeSheet isOpen={isIntakeOpen} onOpenChange={setIsIntakeOpen} customers={customers} pendingCustomers={pendingCustomers} />
    </div>
  );
}

/** Status plus the flags that need attention: warranty, not yet notified. */
function JobBadges({ job }: { job: RepairJobListItem }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-1">
      <RepairStatusBadge status={job.status} />
      {isProvisional(job) && <Badge variant="outline" className="border-amber-400 text-amber-700">{t("repairs.offline.provisional")}</Badge>}
      {job.warrantyOfId && (
        <Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3" />{t("repairs.warrantyReturn")}</Badge>
      )}
      {job.status === "READY" && !job.notifiedAt && (
        <BellRing className="h-4 w-4 text-amber-600" aria-label={t("repairs.stats.readyNotNotified", { count: 1 })} />
      )}
      {job.warranty.active && (
        <Badge variant="secondary" className="gap-1 whitespace-nowrap">
          <ShieldCheck className="h-3 w-3" />
          {t("repairs.inWarranty", { date: format(job.warranty.until!, "PP") })}
        </Badge>
      )}
    </div>
  );
}

/** What matters about the money: still owed while open, the bill once closed. */
function JobAmount({ job, className }: { job: RepairJobListItem; className?: string }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const open = isOpenStatus(job.status);
  return (
    <span className={cn("block text-end tabular-nums whitespace-nowrap", job.totals.balanceDue > 0 && open ? "font-semibold" : "text-muted-foreground", className)}>
      {open
        ? job.totals.balanceDue > 0
          ? formatCurrency(job.totals.balanceDue)
          // A deposit ahead of the charges so far is not a negative debt.
          : `${t("repairs.paid")} ${formatCurrency(job.totals.paid)}`
        : job.totals.credit > 0
          ? `${t("repairs.leftOnAccount")}: ${formatCurrency(job.totals.credit)}`
          : formatCurrency(job.totals.total)}
    </span>
  );
}

function StatCard({
  icon,
  title,
  value,
  hint,
  hintClassName,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  hint?: string;
  hintClassName?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-1 sm:p-6 sm:pb-2">
        <CardTitle className="text-xs font-medium sm:text-sm">{title}</CardTitle>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
        <div className="text-xl sm:text-2xl font-bold tabular-nums">{value}</div>
        {hint && <p className={cn("text-xs text-muted-foreground", hintClassName)}>{hint}</p>}
      </CardContent>
    </Card>
  );
}
