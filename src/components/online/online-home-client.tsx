"use client";

import Link from "next/link";
import { Bike, Boxes, Coins, CreditCard, PackageCheck, Tags, type LucideIcon } from "lucide-react";

import { useNavStatus } from "@/components/shell/use-nav-status";
import { useAuth } from "@/context/auth-context";
import { usePricingProducts } from "@/hooks/use-pricing-products";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

const Stat = ({ label, value, extra, hot, warn }: { label: string; value: string; extra?: string; hot?: boolean; warn?: boolean }) => (
  <div className={cn("min-w-0 rounded-2xl border bg-card p-4", hot && "border-transparent bg-gradient-to-br from-primary to-[hsl(var(--primary-hover))] text-primary-foreground")}>
    <div className={cn("text-sm text-muted-foreground", hot && "text-primary-foreground/85")}>{label}</div>
    <div className={cn("mt-1 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-extrabold tabular-nums", warn && "text-amber-600")}>
      {value}
      {extra && <span className="text-sm font-semibold text-muted-foreground">{extra}</span>}
    </div>
  </div>
);

/**
 * /online: the home of the "Selling on Blink" area. What needs the merchant today on the Blink app (new orders,
 * products without an online price, prices and packs under review), then a door to each online page.
 * Figures come from what this PC already has (the live counters and its own products), so it opens offline.
 */
export function OnlineHomeClient() {
  const { t } = useTranslation();
  const tr = t as unknown as (key: string, o?: Record<string, unknown>) => string;
  const { user } = useAuth();
  const status = useNavStatus();
  const pricing = usePricingProducts();
  const products = pricing.ready ? (pricing.products ?? []) : null;

  const orders = status?.counts?.orders_pending ?? null;
  const packsInReview = status?.counts?.packs_in_review ?? null;
  const total = products?.length ?? null;
  const needPrice = products ? products.filter((p) => !(p.finalPrice > 0)).length : null;
  const inReview = products ? products.filter((p) => p.suggestionStatus === "pending" || p.reviewStatus === "pending").length : null;
  const listed = products ? products.filter((p) => p.finalPrice > 0 && p.reviewStatus === "approved").length : null;
  const show = (n: number | null) => (n === null ? "—" : String(n));
  const owner = user?.posRole === "owner";

  const doors: { href: string; icon: LucideIcon; title: string; note: string; show: boolean }[] = [
    { href: "/orders", icon: PackageCheck, title: tr("sidebar.orders_short"), note: tr("online.door.orders", { count: orders ?? 0 }), show: true },
    { href: "/pricing", icon: Tags, title: tr("sidebar.online_prices"), note: tr("online.door.prices", { need: needPrice ?? 0, review: inReview ?? 0 }), show: true },
    { href: "/packs", icon: Boxes, title: tr("sidebar.packs"), note: tr("online.door.packs", { count: packsInReview ?? 0 }), show: true },
    { href: "/store/riders", icon: Bike, title: tr("sidebar.group.delivery"), note: tr("online.door.delivery"), show: true },
    { href: "/blink-cash", icon: CreditCard, title: tr("sidebar.blink_cash"), note: tr("online.door.blink_cash"), show: owner },
    { href: "/earnings", icon: Coins, title: tr("sidebar.earnings"), note: tr("online.door.earnings"), show: owner },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="font-headline text-2xl font-extrabold">{tr("sidebar.area.blink")}</h1>
        <p className="text-muted-foreground">{tr("online.subtitle")}</p>
      </div>

      <div className="stagger stagger-scale grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat hot label={tr("online.stat.orders")} value={show(orders)} />
        <Stat label={tr("online.stat.listed")} value={show(listed)} extra={total === null ? undefined : tr("online.of", { count: total })} />
        <Stat label={tr("online.stat.need_price")} value={show(needPrice)} warn={!!needPrice} />
        <Stat label={tr("online.stat.review")} value={show(inReview)} />
      </div>

      <ul className="stagger stagger-scale grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {doors.filter((d) => d.show).map((d) => (
          <li key={d.href} className="min-w-0">
            <Link href={d.href} className="flex h-full items-start gap-3 card-hover rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><d.icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block font-bold">{d.title}</span>
                <span className="block text-sm text-muted-foreground">{d.note}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
