
"use client";

import { useState } from "react";
import { useChartMotion } from "@/hooks/use-chart-motion";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useTranslation } from "react-i18next";
import { BarChart as BarChartIcon, ShoppingCart, DollarSign, TrendingUp, Loader2, Truck, FileText } from "lucide-react";
import {
  Bar,
  BarChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrency } from "@/hooks/use-currency";
import { Separator } from "../ui/separator";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { useSnapshot } from "@/hooks/use-snapshot";
import { DEFAULT_STATS_RANGE, otherStatsRanges, statsKey } from "@/lib/offline/reports-keys";
import { loadStats, type StatsData } from "@/lib/offline/reports-loaders";
import { cn } from "@/lib/utils";
import { toLocaleTag } from "@/lib/money";

type RangeKey = 'today' | '7d' | '30d' | 'this-month' | 'this-year';

/** i18n keys for the picker. These never change, so they can live at module scope. */
const RANGE_KEYS: Record<RangeKey, string> = {
    'today': 'stats.range.today',
    '7d': 'stats.range.7d',
    '30d': 'stats.range.30d',
    'this-month': 'stats.range.thisMonth',
    'this-year': 'stats.range.thisYear',
};

export function StatsPageClient() {
  const chartAnim = useChartMotion();
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [selectedRange, setSelectedRange] = useState<RangeKey>(DEFAULT_STATS_RANGE);

  // One saved copy per range. Once a range loaded online the other four are saved in the background (a few KB each), so
  // switching range works offline too; a range never loaded shows "not saved yet" rather than wrong numbers.
  const snap = useSnapshot<StatsData>(statsKey(selectedRange), () => loadStats(selectedRange), {
    minRole: "admin_repair",
    prefetch: () => otherStatsRanges(selectedRange).map((r) => ({ key: statsKey(r), load: () => loadStats(r) })),
  });
  const stats = snap.data;
  const isLoading = snap.loading;

  const header = (
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <CardHeader className="p-0">
          <CardTitle className="text-3xl font-bold tracking-tight">{t('stats.title')}</CardTitle>
          <CardDescription>{t('stats.description')}</CardDescription>
        </CardHeader>
        <div className="flex items-center gap-2 max-w-full">
            <Select value={selectedRange} onValueChange={(value) => setSelectedRange(value as RangeKey)} disabled={isLoading}>
                <SelectTrigger className="w-full sm:w-[180px]">
                    <SelectValue placeholder={t('stats.selectRange')} />
                </SelectTrigger>
                <SelectContent>
                    {Object.entries(RANGE_KEYS).map(([key, labelKey]) => (
                        <SelectItem key={key} value={key}>{t(labelKey as any)}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        </div>
      </div>
  );

  if (isLoading && !stats) {
    return (
        <div className="p-4 md:p-6 space-y-6">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        </div>
    )
  }

  if (!stats) {
    return (
      <div className="p-4 md:p-6 space-y-6">
        {header}
        {snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <p>{snap.error ?? t('reports.stats.error')}</p>}
      </div>
    );
  }

  const {
    totalRevenue,
    totalSales,
    totalItemsSold,
    totalProfit,
    salesChartData,
    topProducts,
    totalSuppliers,
    totalPurchaseOrders,
    totalPOCost,
  } = stats;
  
  const topSuppliers = stats.topSuppliers || [];
  
  const salesChartConfig = {
    total: {
      label: t('stats.chart.sales'),
      color: "hsl(var(--chart-1))",
    },
  };
  
  const topProductsChartConfig = {
      quantity: {
          label: t('stats.chart.quantitySold'),
          color: "hsl(var(--chart-2))",
      },
  };
  
  const topSuppliersChartConfig = {
      total: {
          label: t('stats.chart.totalValue'),
          color: "hsl(var(--chart-3))",
      }
  }

  const salesTickFormatter = (value: string) => {
    // The buckets are local calendar days ("yyyy-MM-dd"). A bare date string is
    // parsed as UTC midnight, which renders the previous day west of Greenwich,
    // so pin it to local midnight instead.
    const date = new Date(`${value}T00:00:00`);
    const rangeKey = selectedRange;
    if (rangeKey === 'this-year') return date.toLocaleDateString(toLocaleTag(i18n.language), { month: 'short' });
    if (rangeKey === '30d' || rangeKey === 'this-month') return date.toLocaleDateString(toLocaleTag(i18n.language), { day: 'numeric' });
    return date.toLocaleDateString(toLocaleTag(i18n.language), { weekday: 'short' });
  };


  return (
    <div className="p-4 md:p-6 space-y-6">
      {header}

      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />

      <div className="stagger stagger-scale grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalRevenue')}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(totalRevenue)}</div>
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalProfit')}</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", totalProfit >= 0 ? "text-green-600" : "text-red-600")}>
                {formatCurrency(totalProfit)}
            </div>
            {(stats.uncostedUnits ?? 0) > 0 && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {t('stats.profitIncomplete', { count: stats.uncostedUnits, revenue: formatCurrency(stats.revenueUncosted ?? 0) })}{" "}
                <Link href="/inventory?filter=no_cost" className="underline">{t('stats.profitIncompleteLink')}</Link>
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalSales')}</CardTitle>
            <ShoppingCart className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">+{totalSales}</div>
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalItemsSold')}</CardTitle>
            <BarChartIcon className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">+{totalItemsSold}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card className="shadow-lg min-w-0">
          <CardHeader>
            <CardTitle>{t('stats.salesPerformance')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer config={salesChartConfig} className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesChartData}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickLine={false}
                    tickMargin={10}
                    axisLine={false}
                    tickFormatter={salesTickFormatter}
                  />
                  <YAxis tickFormatter={(value) => formatCurrency(value as number, { notation: 'compact' })} />
                  <Tooltip cursor={false} content={<ChartTooltipContent indicator="dot" formatter={(value, name, props) => {
                      return (
                        <div className="flex flex-col">
                            <span>{props.payload.date}</span>
                            <span className="font-bold">{formatCurrency(value as number)}</span>
                        </div>
                      )
                  }} />} />
                  <Bar {...chartAnim} dataKey="total" fill="var(--color-total)" radius={4} />
                </BarChart>
              </ResponsiveContainer>
            </ChartContainer>
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader>
            <CardTitle>{t('stats.topSellingProducts')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer config={topProductsChartConfig} className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topProducts} layout="vertical">
                        <CartesianGrid horizontal={false} />
                        <XAxis type="number" />
                        <YAxis dataKey="name" type="category" width={80} tickLine={false} axisLine={false} tick={{fontSize: 12}} />
                        <Tooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                        <Bar {...chartAnim} dataKey="quantity" fill="var(--color-quantity)" radius={4} layout="vertical" />
                    </BarChart>
                </ResponsiveContainer>
            </ChartContainer>
          </CardContent>
        </Card>
      </div>

      <div>
        <Separator className="my-6" />
        <h3 className="text-2xl font-bold tracking-tight mb-4">{t('stats.purchasingStats')}</h3>
      </div>
      
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
         <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalSuppliers')}</CardTitle>
            <Truck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalSuppliers}</div>
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.purchaseOrders')}</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">+{totalPurchaseOrders}</div>
            <p className="text-xs text-muted-foreground">{t('stats.inSelectedPeriod')}</p>
          </CardContent>
        </Card>
        <Card className="shadow-lg min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('stats.totalPOCost')}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(totalPOCost)}</div>
            <p className="text-xs text-muted-foreground">{t('stats.inSelectedPeriod')}</p>
          </CardContent>
        </Card>
      </div>
      
      <div className="grid grid-cols-1 gap-6">
        <Card className="shadow-lg min-w-0">
          <CardHeader>
            <CardTitle>{t('stats.topSuppliers')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer config={topSuppliersChartConfig} className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topSuppliers} layout="vertical">
                        <CartesianGrid horizontal={false} />
                        <XAxis type="number" tickFormatter={(value) => formatCurrency(value as number, { notation: 'compact' })}/>
                        <YAxis dataKey="name" type="category" width={100} tickLine={false} axisLine={false} tick={{fontSize: 12}} />
                        <Tooltip cursor={false} content={<ChartTooltipContent indicator="dot" formatter={(value) => formatCurrency(value as number)} />} />
                        <Bar {...chartAnim} dataKey="total" fill="var(--color-total)" radius={4} layout="vertical" />
                    </BarChart>
                </ResponsiveContainer>
            </ChartContainer>
          </CardContent>
        </Card>
      </div>

    </div>
  );
}
