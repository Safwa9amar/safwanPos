
"use client";

import { isRouteEnabled } from "@/lib/features";
import { useState, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/hooks/use-translation';
import {
  Package,
  BarChart,
  Truck,
  Users,
  Wrench,
  History,
  Landmark,
  Bot,
  Telescope,
  Star,
  Search,
  Banknote,
  PackagePlus,
  LayoutGrid,
  ShoppingBag,
  HandCoins,
} from "lucide-react";
import Link from 'next/link';
import { useAuth } from '@/context/auth-context';
import { SavedDataNote } from '@/components/offline/saved-data-note';
import { useTodayStats } from '@/hooks/use-today-stats';
import type { LegacyRole as UserRole } from '@/lib/blink/types/core';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';
import { useCurrency } from '@/hooks/use-currency';
import { Button } from '../ui/button';
import { IlBag, IlBoxes, IlCoins, IlDefs, IlIncome, IlReceipt, IlShop, LINK_ILLUSTRATIONS } from './illustrations';

type LinkItem = {
  href: string;
  icon: React.ElementType;
  titleKey: string;
  descriptionKey: string;
  role: UserRole[];
  isNew?: boolean;
};

type LinkSection = {
  titleKey: string;
  links: LinkItem[];
};

const allSections: LinkSection[] = [
  {
    titleKey: 'sidebar.core',
    links: [
      { href: "/pos", icon: ShoppingBag, titleKey: "home.links.pos.title", descriptionKey: "home.links.pos.description", role: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
      { href: "/home", icon: LayoutGrid, titleKey: "sidebar.dashboard", descriptionKey: "home.links.dashboard.description", role: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    ]
  },
  {
    titleKey: 'sidebar.management',
    links: [
      { href: "/inventory", icon: Package, titleKey: "home.links.inventory.title", descriptionKey: "home.links.inventory.description", role: ['ADMIN', 'CASHIER'] },
      { href: "/customers", icon: Users, titleKey: "home.links.customers.title", descriptionKey: "home.links.customers.description", role: ['ADMIN', 'CASHIER'] },
      { href: "/debts", icon: HandCoins, titleKey: "sidebar.debts", descriptionKey: "home.links.debts.description", role: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'], isNew: true },
      { href: "/repairs", icon: Wrench, titleKey: "home.links.repairs.title", descriptionKey: "home.links.repairs.description", role: ['PHONE_REPAIR'] },
    ]
  },
   {
    titleKey: 'sidebar.purchases_management',
    links: [
        { href: "/suppliers", icon: Truck, titleKey: "home.links.suppliers.title", descriptionKey: "home.links.suppliers.description", role: ['ADMIN', 'CASHIER'] },
        { href: "/purchases", icon: PackagePlus, titleKey: "sidebar.direct_purchases", descriptionKey: "home.links.purchases.description", role: ['ADMIN', 'CASHIER'] },
    ]
  },
  {
    titleKey: 'sidebar.financial_management',
    links: [
       { href: "/income", icon: Banknote, titleKey: "sidebar.income", descriptionKey: "home.links.income.description", role: ['ADMIN'] },
       { href: "/expenses", icon: Landmark, titleKey: "home.links.expenses.title", descriptionKey: "home.links.expenses.description", role: ['ADMIN'] },
    ]
  },
  {
    titleKey: 'sidebar.analytics',
    links: [
      { href: "/stats", icon: BarChart, titleKey: "home.links.stats.title", descriptionKey: "home.links.stats.description", role: ['ADMIN'] },
      { href: "/reports/history", icon: History, titleKey: "home.links.sales_history.title", descriptionKey: "home.links.sales_history.description", role: ['ADMIN'] },
      { href: "/reports", icon: Bot, titleKey: "home.links.ai_reports.title", descriptionKey: "home.links.ai_reports.description", role: ['ADMIN'] },
      { href: "/product-discovery", icon: Telescope, titleKey: "home.links.product_discovery.title", descriptionKey: "home.links.product_discovery.description", role: ['ADMIN', 'CASHIER'], isNew: true },
    ]
  }
];

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.1,
    },
  },
};

const itemVariants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
  },
};

type HomePageClientProps = {
  /**
   * Products at or below their low-stock alert level.
   *
   * Optional because the launchpad page does not load the product catalogue —
   * it only fetches today's sales stats — so the card is rendered as soon as a
   * caller has the number and stays out of the way until then. The inventory
   * page shows the same count over the data it already has.
   */
  lowStockCount?: number;
};

export function HomePageClient({ lowStockCount }: HomePageClientProps) {
  const { t } = useTranslation();
  // Today's figures come from the saved copy (opens offline); the thin page carries no shop data.
  const { stats: todayStats, savedAt, fromCache } = useTodayStats();
  const { user } = useAuth();
  const { formatCurrency } = useCurrency();
  const [searchTerm, setSearchTerm] = useState('');

  const availableSections = useMemo(() => {
    if (!user?.role) return [];

    return allSections
      .map(section => {
        const filteredLinks = section.links.filter(link => {
          if (!link.role.includes(user.role as UserRole) || !isRouteEnabled(link.href)) {
            return false;
          }
          if (searchTerm) {
            const title = t(link.titleKey).toLowerCase();
            const description = t(link.descriptionKey).toLowerCase();
            return title.includes(searchTerm.toLowerCase()) || description.includes(searchTerm.toLowerCase());
          }
          return true;
        });

        return { ...section, links: filteredLinks };
      })
      .filter(section => section.links.length > 0);
  }, [user, searchTerm, t]);

  return (
    <div className="space-y-6 p-4 md:p-6">
      <IlDefs />
      {/* Welcome banner — Blink gradient + storefront illustration. */}
      <section
        className="relative overflow-hidden rounded-[20px] p-5 text-primary-foreground shadow-[0_10px_24px_hsl(var(--primary)/0.3)] md:p-7"
        style={{ background: "linear-gradient(135deg, hsl(var(--primary) / 0.8), hsl(var(--primary)))" }}
      >
        <p className="relative z-[1] text-xs font-semibold uppercase tracking-wider opacity-80 rtl:tracking-normal">{t('home.title')}</p>
        <h1 className="relative z-[1] mt-1 max-w-xl font-headline text-2xl font-extrabold md:text-3xl">
          {t('home.description', { name: user?.name || 'User' })}
        </h1>
        <div className="relative z-[1] mt-4 max-w-md">
          <Search className="absolute start-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('home.searchPlaceholder')}
            className="h-12 rounded-full border-0 bg-card ps-11 text-base text-foreground shadow-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <IlShop className="pointer-events-none absolute -bottom-1 end-4 hidden w-[36%] max-w-[260px] drop-shadow-[0_6px_10px_hsl(var(--primary)/0.35)] sm:block" />
      </section>

      {todayStats && (
        <div className="space-y-3">
          <SavedDataNote savedAt={savedAt} fromCache={fromCache} />
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold tracking-tight">{t('home.todaySnapshot')}</h2>
            {user?.role !== 'CASHIER' && (
              <Button asChild variant="link">
                <Link href="/stats">{t('home.showMore')}</Link>
              </Button>
            )}
          </div>
          <div className={cn("grid gap-4 sm:grid-cols-2", lowStockCount === undefined ? "lg:grid-cols-4" : "lg:grid-cols-5")}>
            <StatCard label={t('stats.totalRevenue')} value={formatCurrency(todayStats.totalRevenue)} tone="text-primary" Il={IlCoins} />
            {todayStats.totalProfit !== null && (
              <StatCard
                label={t('stats.totalProfit')}
                value={formatCurrency(todayStats.totalProfit)}
                tone={todayStats.totalProfit >= 0 ? "text-success" : "text-destructive"}
                Il={IlIncome}
              />
            )}
            <StatCard label={t('stats.totalSales')} value={`+${todayStats.totalSales}`} Il={IlReceipt} />
            <StatCard label={t('stats.totalItemsSold')} value={`+${todayStats.totalItemsSold}`} Il={IlBag} />
            {lowStockCount !== undefined && (
              <Link href="/inventory" className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <StatCard
                  label={t('home.lowStock')}
                  value={String(lowStockCount)}
                  tone={lowStockCount > 0 ? "text-warning" : undefined}
                  hint={t('home.lowStockDescription')}
                  Il={IlBoxes}
                  interactive
                />
              </Link>
            )}
          </div>
        </div>
      )}

      {availableSections.map(section => (
        <motion.div
          key={section.titleKey}
          className="space-y-3"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          <motion.h2 variants={itemVariants} className="text-xl font-bold tracking-tight">{t(section.titleKey)}</motion.h2>
          <motion.div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4" variants={containerVariants}>
            {section.links.map(link => {
              const Icon = link.icon;
              const Il = LINK_ILLUSTRATIONS[link.href];
              return (
                <motion.div key={link.href} variants={itemVariants}>
                  <Link
                    href={link.href}
                    className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="relative flex h-full min-h-[132px] flex-col overflow-hidden rounded-2xl bg-card p-4 shadow-[0_4px_11px_rgb(209_213_219/0.75)] ring-1 ring-transparent transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:ring-primary/30 dark:shadow-none dark:ring-border">
                      {link.isNew && (
                        <span className="absolute end-3 top-3 z-[2] flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Star className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <span className="relative z-[1] flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-primary">
                        <Icon className="h-5 w-5" />
                      </span>
                      <p className="relative z-[1] mt-3 font-bold">{t(link.titleKey)}</p>
                      <p className="relative z-[1] mt-1 max-w-[54%] text-xs leading-snug text-muted-foreground">
                        {t(link.descriptionKey)}
                      </p>
                      {Il && (
                        <Il className="pointer-events-none absolute -bottom-2 -end-1.5 w-[44%] max-w-[150px] transition-transform duration-300 group-hover:scale-105" />
                      )}
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </motion.div>
        </motion.div>
      ))}

      {availableSections.length === 0 && (
        <div className="py-16 text-center text-muted-foreground">
          <p className="text-lg font-semibold">{t('home.noResults')}</p>
          <p>{t('home.noResultsDescription')}</p>
        </div>
      )}
    </div>
  );
}

/** A "Today's snapshot" card with its corner illustration. */
function StatCard({
  label,
  value,
  tone,
  hint,
  Il,
  interactive,
}: {
  label: string;
  value: string;
  tone?: string;
  hint?: string;
  Il: (p: React.SVGProps<SVGSVGElement>) => React.JSX.Element;
  interactive?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative h-full min-h-[104px] overflow-hidden rounded-2xl bg-card p-4 shadow-[0_4px_11px_rgb(209_213_219/0.75)] dark:shadow-none dark:ring-1 dark:ring-border",
        interactive && "transition-all hover:-translate-y-0.5 hover:shadow-lg"
      )}
    >
      <p className="relative z-[1] text-xs font-semibold text-muted-foreground">{label}</p>
      <p className={cn("relative z-[1] mt-1.5 text-2xl font-extrabold tabular-nums", tone)}>{value}</p>
      {hint && <p className="relative z-[1] mt-1 max-w-[60%] text-[11px] text-muted-foreground">{hint}</p>}
      <Il className="pointer-events-none absolute -bottom-1.5 -end-1 w-[46%] max-w-[140px]" />
    </div>
  );
}
