"use client";

import Link from "next/link";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { useState } from "react";
import { AlertTriangle, ArrowRight, Bot, Check, PackagePlus, Pencil, Star, TrendingDown, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { saveWeeklyGoal } from "@/app/strategy/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/context/auth-context";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { weeklyGoalCall } from "@/lib/offline/reports-calls";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { currencyLabel, formatMoney, formatNumber } from "@/lib/money";
import {
  actionTarget,
  benchmarkBars,
  daysLeft,
  goalPercent,
  metricValue,
  neededPerDay,
  parseGoalInput,
  type StrategyAction,
  type StrategyData,
} from "@/lib/strategy";
import { cn } from "@/lib/utils";
import { SuggestionCard } from "./blink-ai-chat";

const PRIORITY_KEY = { high: "priority_high", medium: "priority_med", low: "priority_low" } as const;
const PRIORITY_CLASS = {
  high: "bg-destructive/10 text-destructive",
  medium: "bg-warning/15 text-warning-foreground dark:text-warning",
  low: "bg-muted text-muted-foreground",
} as const;
const CTA_KEY: Record<StrategyAction["kind"], string> = {
  photos: "cta_fix_now",
  restock: "cta_restock",
  reviews: "cta_reply",
  pricing: "cta_review",
  catalog: "cta_add",
  bundle: "cta_create_promo",
  hours: "cta_set_hours",
  goal: "cta_set_goal",
};
const PROMO_KEY = {
  bundle_discount: "promo_bundle",
  buy_x_get_y: "promo_bogo",
  free_delivery: "promo_delivery",
  happy_hour: "promo_happy_hour",
} as const;
const METRIC_KEY = {
  rating: "metric_rating",
  repeat_customers: "metric_repeat",
  avg_order_value: "metric_aov",
  orders_per_day: "metric_orders_day",
  catalog_size: "metric_catalog",
  acceptance_rate: "metric_acceptance",
} as const;

export function StrategyOverview({ data, onAskAi }: { data: StrategyData; onAskAi: () => void }) {
  const { t, language } = useTranslation();
  const money = (n: number) => formatMoney(n, language, 0);
  const [goalOpen, setGoalOpen] = useState(false);
  // The saved suggestions are the snapshot's own (a status change is patched into it at once).
  const saved = data.suggestions;

  const wg = data.weekly_goal;
  const pct = goalPercent(wg.goal, wg.current);

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("strategy.action_plan")} value={formatNumber(data.summary.open_actions, language)} sub={t("strategy.open_actions", { count: data.summary.open_actions })} />
        <Stat label={t("strategy.potential_uplift")} value={money(data.summary.potential_gain)} sub={t("strategy.potential_gain", { amount: money(data.summary.potential_gain) })} />
        <Stat
          label={t("strategy.benchmark")}
          value={data.benchmark.metrics.length ? t("strategy.top_percent", { percent: data.benchmark.rank_percent }) : "—"}
          sub={t("strategy.stores_compared", { count: data.benchmark.compared_stores })}
        />
        <Stat
          label={t("strategy.weekly_goal")}
          value={wg.goal > 0 ? `${pct}%` : "—"}
          sub={wg.goal > 0 ? t("strategy.of_goal", { goal: money(wg.goal) }) : t("strategy.goal_unset")}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ActionPlan actions={data.action_plan} onGoal={() => setGoalOpen(true)} className="xl:col-span-2" />
        <WeeklyGoalCard wg={wg} onEdit={() => setGoalOpen(true)} money={money} />
      </div>

      <Pricing rows={data.pricing} money={money} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Promotions items={data.promotions} />
        <Benchmark data={data} money={money} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <MissedDemand items={data.missed_demand} />
        <Reputation data={data} />
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle>{t("strategy.tab_chats")}</CardTitle>
            <CardDescription>{t("strategy.chats_subtitle", { count: saved.length })}</CardDescription>
          </div>
          <Button size="sm" onClick={onAskAi}>
            <Bot className="me-2 h-4 w-4" />
            {t("strategy.ask_new")}
          </Button>
        </CardHeader>
        <CardContent>
          {saved.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center">
              <p className="font-medium">{t("strategy.chats_empty_title")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("strategy.chats_empty_sub")}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {saved.map((s) => (
                <div key={s.id} className="rounded-lg border p-3">
                  <SuggestionCard suggestion={s} />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <GoalDialog open={goalOpen} onOpenChange={setGoalOpen} current={wg.goal} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}

function Empty({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-dashed p-6 text-center">
      <p className="font-medium">{title}</p>
      {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
    </div>
  );
}

function ActionPlan({ actions, onGoal, className }: { actions: StrategyAction[]; onGoal: () => void; className?: string }) {
  const { t } = useTranslation();
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{t("strategy.action_plan")}</CardTitle>
        <CardDescription>{actions.length ? t("strategy.complete_all", { count: actions.length }) : ""}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {actions.length === 0 && <Empty title={t("strategy.all_done")} sub={t("strategy.all_done_sub")} />}
        {actions.map((a) => {
          const target = actionTarget(a.kind);
          return (
            <div key={a.id} className="flex items-start gap-3 rounded-lg border p-3">
              <span className={cn("mt-0.5 rounded-full px-2 py-0.5 text-xs font-semibold", PRIORITY_CLASS[a.priority])}>
                {t(`strategy.${PRIORITY_KEY[a.priority]}`)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium"><bdi>{a.title}</bdi></p>
                <p className="text-sm text-muted-foreground"><bdi>{a.detail}</bdi></p>
                <p className="mt-1 text-xs font-medium text-success"><bdi>{a.impact}</bdi></p>
              </div>
              {"href" in target ? (
                <Button size="sm" variant="outline" asChild>
                  <Link href={target.href}>
                    {t(`strategy.${CTA_KEY[a.kind]}` as never)}
                    <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                  </Link>
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => (a.kind === "goal" ? onGoal() : scrollTo(target.anchor))}>
                  {t(`strategy.${CTA_KEY[a.kind]}` as never)}
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function WeeklyGoalCard({ wg, onEdit, money }: { wg: StrategyData["weekly_goal"]; onEdit: () => void; money: (n: number) => string }) {
  const chartAnim = useChartMotion();
  const { t } = useTranslation();
  const left = daysLeft(wg.days);
  const pct = goalPercent(wg.goal, wg.current);
  const need = neededPerDay(wg.goal, wg.current, left);
  const hit = wg.goal > 0 && wg.current >= wg.goal;
  return (
    <Card id="strategy-goal" className="scroll-mt-4">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div>
          <CardTitle>{t("strategy.weekly_goal_title")}</CardTitle>
          <CardDescription>{t("strategy.this_week")}</CardDescription>
        </div>
        <Button size="sm" variant="ghost" onClick={onEdit}>
          <Pencil className="me-2 h-4 w-4" />
          {wg.goal > 0 ? t("strategy.edit_goal") : t("strategy.cta_set_goal")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-2xl font-bold">{t("strategy.goal_this_week", { amount: money(wg.current) })}</p>
        {wg.goal > 0 ? (
          <>
            <Progress value={pct} />
            <div className="flex justify-between text-sm">
              <span className="font-semibold text-primary">{t("strategy.pct_days_left", { percent: pct, count: left })}</span>
              {!hit && <span className="text-muted-foreground">{t("strategy.need_per_day", { amount: money(need) })}</span>}
            </div>
            {hit && <p className="flex items-center gap-1 text-sm font-medium text-success"><Check className="h-4 w-4" />{t("strategy.goal_hit")}</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("strategy.goal_unset_sub")}</p>
        )}
        <div dir="ltr" className="h-36">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={wg.days} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip formatter={(v: number) => money(v)} cursor={{ fill: "hsl(var(--muted))" }} />
              <Bar {...chartAnim} dataKey="revenue" radius={[4, 4, 0, 0]}>
                {wg.days.map((d, i) => (
                  <Cell key={i} fill={d.is_today ? "hsl(var(--chart-1))" : "hsl(var(--chart-2))"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {wg.past_weeks.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">{t("strategy.past_weeks")}</p>
            <div className="flex flex-wrap gap-2">
              {wg.past_weeks.map((w) => (
                <Badge key={w.label} variant={w.hit ? "default" : "secondary"} className="gap-1">
                  {w.label} · {w.hit ? t("strategy.hit") : t("strategy.missed")}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Pricing({ rows, money }: { rows: StrategyData["pricing"]; money: (n: number) => string }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("strategy.pricing_title")}</CardTitle>
        <CardDescription>{rows.length ? t("strategy.price_hint") : ""}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Empty title={t("strategy.pricing_empty_title")} sub={t("strategy.pricing_empty")} />
        ) : (
          <>
          <ul className="space-y-3 md:hidden">
            {rows.map((r) => {
              const up = r.suggested_price > r.current_price;
              return (
                <li key={r.product_id} className="rounded-lg border p-3">
                  <div className="flex items-center gap-3">
                    {r.image && <img src={r.image} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />}
                    <div className="min-w-0">
                      <p className="break-words font-medium"><bdi>{r.title}</bdi></p>
                      <p className="break-words text-xs text-muted-foreground"><bdi>{r.reason}</bdi></p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("strategy.current")}</dt>
                      <dd className="tabular-nums">{money(r.current_price)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("strategy.market_avg")}</dt>
                      <dd className="tabular-nums">{money(r.market_price)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("strategy.suggested")}</dt>
                      <dd className="inline-flex items-center gap-1 font-semibold tabular-nums">
                        {up ? <TrendingUp className="h-4 w-4 text-success" /> : <TrendingDown className="h-4 w-4 text-warning" />}
                        {money(r.suggested_price)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("strategy.potential_uplift")}</dt>
                      <dd className="text-success"><bdi>{r.impact}</bdi></dd>
                    </div>
                  </dl>
                  <Button size="sm" variant="outline" asChild className="mt-3 w-full">
                    <Link href="/inventory">{t("strategy.review_pricing")}</Link>
                  </Button>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-start">{t("strategy.pricing")}</TableHead>
                <TableHead className="text-start">{t("strategy.current")}</TableHead>
                <TableHead className="text-start">{t("strategy.market_avg")}</TableHead>
                <TableHead className="text-start">{t("strategy.suggested")}</TableHead>
                <TableHead className="text-start">{t("strategy.potential_uplift")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const up = r.suggested_price > r.current_price;
                return (
                  <TableRow key={r.product_id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        {r.image && <img src={r.image} alt="" className="h-9 w-9 rounded-md object-cover" />}
                        <div>
                          <p className="font-medium"><bdi>{r.title}</bdi></p>
                          <p className="text-xs text-muted-foreground"><bdi>{r.reason}</bdi></p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{money(r.current_price)}</TableCell>
                    <TableCell>{money(r.market_price)}</TableCell>
                    <TableCell className="font-semibold">
                      <span className="inline-flex items-center gap-1">
                        {up ? <TrendingUp className="h-4 w-4 text-success" /> : <TrendingDown className="h-4 w-4 text-warning" />}
                        {money(r.suggested_price)}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-success"><bdi>{r.impact}</bdi></TableCell>
                    <TableCell>
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/inventory">{t("strategy.review_pricing")}</Link>
                      </Button>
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
  );
}

function Promotions({ items }: { items: StrategyData["promotions"] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("strategy.promotions_title")}</CardTitle>
        <CardDescription>{t("strategy.promotions_subtitle", { count: items.length })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.length === 0 && <Empty title={t("strategy.promo_empty_title")} sub={t("strategy.promo_empty")} />}
        {items.map((p) => (
          <div key={p.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <Badge variant="secondary" className="mb-1">{t(`strategy.${PROMO_KEY[p.kind] ?? "promo_other"}` as never)}</Badge>
                <p className="font-medium"><bdi>{p.title}</bdi></p>
                <p className="text-sm text-muted-foreground"><bdi>{p.detail}</bdi></p>
                <p className="mt-1 text-xs font-medium text-success"><bdi>{p.impact}</bdi></p>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link href="/packs">
                  <PackagePlus className="me-2 h-4 w-4" />
                  {t("strategy.create_pack")}
                </Link>
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Benchmark({ data, money }: { data: StrategyData; money: (n: number) => string }) {
  const chartAnim = useChartMotion();
  const { t } = useTranslation();
  const b = data.benchmark;
  const empty = b.compared_stores === 0 || b.metrics.length === 0;
  const chart = b.metrics.map((m) => ({
    name: t(`strategy.${METRIC_KEY[m.key]}` as never),
    ...(() => {
      const bars = benchmarkBars(m);
      return { you: bars.you, area: bars.area };
    })(),
    youLabel: metricValue(m.key, m.you, money),
    areaLabel: metricValue(m.key, m.area, money),
  }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("strategy.benchmark_title")}</CardTitle>
        <CardDescription>
          {empty ? t("strategy.bench_empty") : `${t("strategy.top_percent", { percent: b.rank_percent })} · ${t("strategy.compared_to", { count: b.compared_stores })}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {empty ? (
          <Empty title={t("strategy.bench_empty_title")} sub={t("strategy.bench_empty")} />
        ) : (
          <>
            <div dir="ltr" className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" hide domain={[0, 100]} />
                  <YAxis type="category" dataKey="name" width={120} tickLine={false} axisLine={false} fontSize={12} />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))" }}
                    formatter={(_v: number, key: string, item) =>
                      [key === "you" ? item.payload.youLabel : item.payload.areaLabel, key === "you" ? t("strategy.you") : t("strategy.area_avg")]
                    }
                  />
                  <Legend formatter={(v) => (v === "you" ? t("strategy.you") : t("strategy.area_avg"))} />
                  <Bar {...chartAnim} dataKey="you" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} />
                  <Bar {...chartAnim} dataKey="area" fill="hsl(var(--chart-2))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
              {b.metrics.map((m) => (
                <li key={m.key} className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-1.5">
                  <span>{t(`strategy.${METRIC_KEY[m.key]}` as never)}</span>
                  <span className={m.better ? "font-semibold text-success" : "font-semibold text-warning-foreground dark:text-warning"}>
                    {metricValue(m.key, m.you, money)} / {metricValue(m.key, m.area, money)} · {m.better ? t("strategy.better") : t("strategy.behind")}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MissedDemand({ items }: { items: StrategyData["missed_demand"] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("strategy.missed_title_screen")}</CardTitle>
        <CardDescription>{items.length ? t("strategy.missed_explainer") : ""}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.length === 0 && <Empty title={t("strategy.missed_empty_title")} sub={t("strategy.missed_empty")} />}
        {items.map((m) => (
          <div key={m.library_product_id} className="flex items-center gap-3 rounded-lg border p-3">
            {m.image && <img src={m.image} alt="" className="h-10 w-10 rounded-md object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium"><bdi>{m.title}</bdi></p>
              <p className="text-xs text-muted-foreground">
                {m.reason === "out_of_stock" ? t("strategy.oos_line") : t("strategy.missed_sub", { count: m.stores_stocking })}
              </p>
            </div>
            <Badge variant={m.reason === "out_of_stock" ? "destructive" : "secondary"}>
              {m.reason === "out_of_stock" ? t("strategy.out_of_stock") : t("strategy.n_stores", { count: m.stores_stocking })}
            </Badge>
            <Button size="sm" variant="outline" asChild>
              <Link href="/inventory">{m.reason === "out_of_stock" ? t("strategy.cta_restock") : t("strategy.add_product")}</Link>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Reputation({ data }: { data: StrategyData }) {
  const { t, language } = useTranslation();
  const r = data.reputation;
  const max = Math.max(1, ...r.distribution.map((d) => d.count));
  return (
    <Card id="strategy-reputation" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>{t("strategy.reputation_title")}</CardTitle>
        <CardDescription>
          {r.review_count > 0 ? t("strategy.rep_rating", { rating: r.rating.toFixed(1), count: r.review_count }) : t("strategy.no_reviews")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {r.needs_reply > 0 && (
          <div className="flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <p className="font-medium">{t("strategy.rep_need_reply", { count: r.needs_reply })}</p>
              <p className="text-muted-foreground">{t("strategy.rep_sub")} {t("strategy.reviews_read_only")}</p>
            </div>
          </div>
        )}
        {r.review_count === 0 ? (
          <Empty title={t("strategy.no_reviews")} sub={t("strategy.no_reviews_sub")} />
        ) : (
          <>
            <div className="space-y-1">
              {[...r.distribution].sort((a, b) => b.stars - a.stars).map((d) => (
                <div key={d.stars} className="flex items-center gap-2 text-xs">
                  <span className="flex w-8 items-center gap-0.5">{d.stars}<Star className="h-3 w-3 fill-warning text-warning" /></span>
                  <Progress value={(d.count / max) * 100} className="h-2" />
                  <span className="w-8 text-end text-muted-foreground">{formatNumber(d.count, language)}</span>
                </div>
              ))}
            </div>
            {r.reviews.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("strategy.latest_reviews")}</p>
                {r.reviews.slice(0, 4).map((rv) => (
                  <div key={rv.order_id} className="rounded-lg border p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium"><bdi>{rv.customer_name}</bdi></span>
                      <span className="flex items-center gap-1">{rv.rating}<Star className="h-3 w-3 fill-warning text-warning" /></span>
                    </div>
                    <p dir="auto" className="text-start text-muted-foreground">{rv.review || t("strategy.no_comment")}</p>
                    {rv.reply ? (
                      <p className="mt-1 text-xs"><span className="font-medium">{t("strategy.your_reply")}: </span><bdi>{rv.reply}</bdi></p>
                    ) : (
                      rv.rating <= 3 && <Badge variant="secondary" className="mt-1">{t("strategy.needs_reply")}</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function GoalDialog({ open, onOpenChange, current }: { open: boolean; onOpenChange: (o: boolean) => void; current: number }) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const queueApiCall = useQueueApiCall();
  const [value, setValue] = useState(current > 0 ? String(current) : "");
  const [saving, setSaving] = useState(false);
  const parsed = parseGoalInput(value);

  const save = async () => {
    if (parsed === null) return;
    setSaving(true);
    if (!user?.storeId) {
      setSaving(false);
      return;
    }
    // Online it is today's server action; offline it is saved on this PC and sent later. The page shows the new goal at once.
    const res = await queueApiCall({ ...weeklyGoalCall(user.storeId, parsed), direct: () => saveWeeklyGoal(parsed) });
    setSaving(false);
    if (res.status === "failed") {
      toast({ variant: "destructive", title: t("strategy.goal_save_failed"), description: res.error });
      return;
    }
    toast(res.status === "queued" ? { title: t("reports.savedOffline"), description: t("reports.savedOfflineDescription") } : { title: t("strategy.goal_saved") });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setValue(current > 0 ? String(current) : ""); onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("strategy.edit_goal")}</DialogTitle>
          <DialogDescription>{t("strategy.edit_goal_sub", { currency: currencyLabel(language) })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="weekly-goal">{t("strategy.goal_label")}</Label>
          <Input id="weekly-goal" inputMode="numeric" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t("strategy.cancel")}</Button>
          <Button onClick={save} disabled={saving || parsed === null}>{t("strategy.save_goal")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
