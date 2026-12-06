"use client";

import { useState } from "react";
import Link from "next/link";
import { endOfDay, endOfMonth, endOfYear, format, startOfDay, startOfMonth, startOfYear, subDays } from "date-fns";
import {
  AlarmClock,
  Ban,
  Banknote,
  CreditCard,
  Hourglass,
  Loader2,
  PackageCheck,
  ShieldAlert,
  TrendingUp,
  Wallet,
  Wrench,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import type { RepairStats } from "@/lib/repair-stats";
import { getRepairStats } from "@/app/repairs/stats/actions";
import { useSnapshot } from "@/hooks/use-snapshot";
import { REPAIRS_MIN_ROLE, repairStatsKey } from "@/lib/offline/repairs-data";
import { ensureOk } from "@/lib/offline/snapshots";
import { relativeTime } from "@/lib/offline/relative-time";
import { RepairStatusBadge } from "./status-badge";

const RANGES = ["today", "7d", "30d", "this-month", "this-year"] as const;
type RangeKey = (typeof RANGES)[number];

/** Resolved when asked, so a tab left open overnight still means today. */
function dateRangeFor(key: RangeKey): { from: Date; to: Date } {
  const now = new Date();
  switch (key) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "7d":
      return { from: subDays(startOfDay(now), 6), to: endOfDay(now) };
    case "this-month":
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case "this-year":
      return { from: startOfYear(now), to: endOfYear(now) };
    case "30d":
    default:
      return { from: subDays(startOfDay(now), 29), to: endOfDay(now) };
  }
}

export function RepairStatsClient() {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [range, setRange] = useState<RangeKey>("30d");
  // Server-computed figures, one snapshot per period (never recomputed here: offline they show what was last fetched for that period).
  const snap = useSnapshot<RepairStats>(repairStatsKey(range), async () => ensureOk(await getRepairStats(dateRangeFor(range), -new Date().getTimezoneOffset())), { minRole: REPAIRS_MIN_ROLE });
  const stats = snap.data;
  const error = snap.error && !stats ? snap.error : null;
  const isLoading = snap.loading;

  const chartConfig = {
    revenue: { label: t("repairs.statsPage.revenue"), color: "hsl(var(--chart-1))" },
    profit: { label: t("repairs.statsPage.profit"), color: "hsl(var(--chart-2))" },
  };

  // Bucket keys are local calendar days or months; pin them to local midnight
  // so they don't render as the day before west of Greenwich.
  const bucketLabel = (key: string) =>
    stats?.seriesUnit === "month"
      ? format(new Date(`${key}-01T00:00:00`), "MMM")
      : format(new Date(`${key}T00:00:00`), "d MMM");

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("repairs.statsPage.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("repairs.statsPage.description")}</p>
        </div>
        <div className="flex items-center gap-2">
          {isLoading && stats && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
          <Select
            value={range}
            onValueChange={(v) => setRange(v as RangeKey)}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((key) => (
                <SelectItem key={key} value={key}>
                  {t(`repairs.statsPage.ranges.${key}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {stats && snap.fromCache && snap.savedAt && (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">{t("repairs.offline.statsNote", { when: relativeTime(snap.savedAt, language) })}</p>
      )}
      {error ? (
        <p className="py-12 text-center text-destructive">{error}</p>
      ) : !stats ? (
        snap.notSaved ? <p className="py-12 text-center text-muted-foreground">{t("repairs.offline.statsNone")}</p> : <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
      ) : (
        <div className={cn("space-y-6 transition-opacity", isLoading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard
              icon={<Wallet className="h-4 w-4" />}
              title={t("repairs.statsPage.revenue")}
              value={formatCurrency(stats.revenue)}
              hint={t("repairs.statsPage.averageTicket", { amount: formatCurrency(stats.averageTicket) })}
            />
            <StatCard
              icon={<TrendingUp className="h-4 w-4" />}
              title={t("repairs.statsPage.profit")}
              value={formatCurrency(stats.profit)}
              valueClassName={stats.profit < 0 ? "text-red-600" : "text-emerald-600"}
              hint={t("repairs.statsPage.partsCost", { amount: formatCurrency(stats.partsCost) })}
            />
            <StatCard
              icon={<Wrench className="h-4 w-4" />}
              title={t("repairs.statsPage.received")}
              value={String(stats.received)}
              hint={t("repairs.statsPage.collectedCount", { count: stats.collected })}
            />
            <StatCard
              icon={<Hourglass className="h-4 w-4" />}
              title={t("repairs.statsPage.turnaround")}
              value={
                stats.medianTurnaroundDays === null
                  ? "—"
                  : t("repairs.statsPage.days", { count: stats.medianTurnaroundDays })
              }
              hint={t("repairs.statsPage.turnaroundHint")}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>{t("repairs.statsPage.chartTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                {stats.collected === 0 ? (
                  <p className="py-16 text-center text-sm text-muted-foreground">{t("repairs.statsPage.noCollected")}</p>
                ) : (
                  <ChartContainer config={chartConfig} className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.series}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey="key" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={bucketLabel} minTickGap={16} />
                        <YAxis width={56} tickFormatter={(v) => formatCurrency(v as number, { notation: "compact" })} />
                        <Tooltip
                          cursor={false}
                          content={
                            <ChartTooltipContent
                              labelFormatter={(_, payload) => bucketLabel(String(payload?.[0]?.payload?.key ?? ""))}
                              formatter={(value, name) => (
                                <div className="flex w-full justify-between gap-4">
                                  <span className="text-muted-foreground">{chartConfig[name as keyof typeof chartConfig]?.label}</span>
                                  <span className="font-mono font-medium tabular-nums">{formatCurrency(value as number)}</span>
                                </div>
                              )}
                            />
                          }
                        />
                        <Bar dataKey="revenue" fill="var(--color-revenue)" radius={4} />
                        <Bar dataKey="profit" fill="var(--color-profit)" radius={4} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("repairs.statsPage.moneyTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Row icon={<Banknote className="h-4 w-4" />} label={t("repairs.cash")} value={formatCurrency(stats.cashTaken)} />
                <Row icon={<CreditCard className="h-4 w-4" />} label={t("repairs.card")} value={formatCurrency(stats.cardTaken)} />
                <Row
                  icon={<Wallet className="h-4 w-4" />}
                  label={t("repairs.statsPage.creditGiven")}
                  value={formatCurrency(stats.creditGiven)}
                />
                <div className="border-t pt-3">
                  <Row
                    icon={<Ban className="h-4 w-4" />}
                    label={t("repairs.statsPage.cancelled")}
                    value={String(stats.cancelled)}
                  />
                </div>
                <Row
                  icon={<ShieldAlert className="h-4 w-4" />}
                  label={t("repairs.statsPage.warrantyReturns")}
                  value={
                    stats.collected > 0
                      ? `${stats.warrantyReturns} (${Math.round((stats.warrantyReturns / stats.collected) * 100)}%)`
                      : String(stats.warrantyReturns)
                  }
                />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t("repairs.statsPage.topDevices")}</CardTitle>
              </CardHeader>
              <CardContent>
                {stats.topDevices.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">{t("repairs.statsPage.noJobs")}</p>
                ) : (
                  <ul className="space-y-3">
                    {stats.topDevices.map((device) => {
                      const share = stats.received > 0 ? (device.count / stats.received) * 100 : 0;
                      return (
                        <li key={device.model} className="space-y-1">
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="min-w-0 truncate font-medium">{device.model}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {device.count} · {formatCurrency(device.revenue)}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-muted">
                            <div className="h-1.5 rounded-full bg-primary" style={{ width: `${share}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle>{t("repairs.statsPage.inShopNow")}</CardTitle>
                <Button variant="link" className="h-auto p-0" asChild>
                  <Link href="/repairs">{t("repairs.statsPage.viewJobs")}</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                {stats.openCount === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">{t("repairs.statsPage.nothingOpen")}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {stats.openByStatus.map(({ status, count }) => (
                      <span key={status} className="flex items-center gap-1.5">
                        <RepairStatusBadge status={status} />
                        <span className="text-sm font-semibold tabular-nums">{count}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="space-y-3 border-t pt-3 text-sm">
                  <Row
                    icon={<Wallet className="h-4 w-4" />}
                    label={t("repairs.statsPage.openBalance")}
                    value={formatCurrency(stats.openBalanceDue)}
                  />
                  <Row
                    icon={<PackageCheck className="h-4 w-4" />}
                    label={t("repairs.statsPage.stalePickups")}
                    value={String(stats.stalePickups)}
                    valueClassName={stats.stalePickups > 0 ? "text-amber-600" : undefined}
                  />
                  <Row
                    icon={<AlarmClock className="h-4 w-4" />}
                    label={t("repairs.statsPage.oldestOpen")}
                    value={stats.oldestOpenDays === null ? "—" : t("repairs.statsPage.days", { count: stats.oldestOpenDays })}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className={cn("font-semibold tabular-nums", valueClassName)}>{value}</span>
    </div>
  );
}

function StatCard({
  icon,
  title,
  value,
  hint,
  valueClassName,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  hint?: string;
  valueClassName?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-1 sm:p-6 sm:pb-2">
        <CardTitle className="text-xs font-medium sm:text-sm">{title}</CardTitle>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
        <div className={cn("text-xl sm:text-2xl font-bold tabular-nums", valueClassName)}>{value}</div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
