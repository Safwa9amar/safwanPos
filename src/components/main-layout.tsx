"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart,
  Bot,
  Banknote,
  ChartColumn,
  FileStack,
  HandCoins,
  History,
  Landmark,
  LayoutGrid,
  type LucideIcon,
  Package,
  PackageCheck,
  PackagePlus,
  ScanLine,
  ShoppingBag,
  Telescope,
  Truck,
  Users,
  Wrench,
  Store,
  Boxes,
  Lightbulb,
} from "lucide-react";

import { BlinkWordmark } from "@/components/icons";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { OrdersHeaderLink } from "@/components/orders/orders-header-link";
import { OrdersNavBadge } from "@/components/orders/orders-nav-badge";
import { NotificationsBell } from "@/components/store/notifications-bell";
import { RequiredActionsIndicator } from "@/components/store/required-actions-indicator";
import { StoreSwitcher } from "@/components/shell/store-switcher";
import { LockButton, UserMenu } from "@/components/shell/user-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { PosRole } from "@/lib/blink/types/core";

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];
const ADMIN: PosRole[] = ["owner", "manager"];

interface NavItem {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  roles: PosRole[];
  /** Exact match instead of prefix. */
  exact?: boolean;
  /** Prefixes that must NOT light this item (sub-sections with their own entry). */
  excludes?: string[];
}
interface NavSection {
  labelKey?: string;
  items: NavItem[];
}

// Role visibility mirrors the route gates in src/middleware.ts.
const NAV: NavSection[] = [
  {
    labelKey: "sidebar.core",
    items: [
      { href: "/pos", labelKey: "sidebar.pos_screen", icon: ShoppingBag, roles: ALL, exact: true },
      { href: "/orders", labelKey: "sidebar.orders", icon: PackageCheck, roles: ALL },
      { href: "/home", labelKey: "sidebar.dashboard", icon: LayoutGrid, roles: ALL, exact: true },
    ],
  },
  {
    labelKey: "sidebar.management",
    items: [
      { href: "/inventory", labelKey: "sidebar.inventory_management", icon: Package, roles: ALL },
      { href: "/customers", labelKey: "sidebar.customers_management", icon: Users, roles: ALL },
      { href: "/debts", labelKey: "sidebar.debts", icon: HandCoins, roles: ALL },
      {
        href: "/repairs",
        labelKey: "sidebar.repairs",
        icon: Wrench,
        roles: ADMIN_REPAIR,
        excludes: ["/repairs/purchases", "/repairs/stats"],
      },
      { href: "/repairs/purchases", labelKey: "sidebar.repair_purchases", icon: ScanLine, roles: ADMIN_REPAIR },
      { href: "/repairs/stats", labelKey: "sidebar.repair_stats", icon: ChartColumn, roles: ADMIN_REPAIR },
    ],
  },
  {
    labelKey: "sidebar.store_section",
    items: [
      { href: "/store", labelKey: "sidebar.store_settings", icon: Store, roles: ADMIN },
      { href: "/packs", labelKey: "sidebar.packs", icon: Boxes, roles: ADMIN },
      { href: "/strategy", labelKey: "sidebar.strategy", icon: Lightbulb, roles: ADMIN },
    ],
  },
  {
    labelKey: "sidebar.purchases_management",
    items: [
      { href: "/suppliers", labelKey: "sidebar.suppliers", icon: Truck, roles: ALL },
      { href: "/purchases", labelKey: "sidebar.direct_purchases", icon: PackagePlus, roles: ALL },
    ],
  },
  {
    labelKey: "sidebar.financial_management",
    items: [
      { href: "/income", labelKey: "sidebar.income", icon: Banknote, roles: ADMIN_REPAIR },
      { href: "/expenses", labelKey: "sidebar.expenses", icon: Landmark, roles: ADMIN_REPAIR },
    ],
  },
  {
    labelKey: "sidebar.analytics",
    items: [
      { href: "/stats", labelKey: "sidebar.stats", icon: BarChart, roles: ADMIN_REPAIR },
      { href: "/reports/history", labelKey: "sidebar.sales_history", icon: History, roles: ADMIN_REPAIR },
      { href: "/reports", labelKey: "reports.ai_reports", icon: Bot, roles: ADMIN_REPAIR, exact: true },
      // Saved AI reports: the page existed but nothing linked to it.
      { href: "/reports/ai-history", labelKey: "reports.history.title", icon: FileStack, roles: ADMIN_REPAIR },
      { href: "/product-discovery", labelKey: "home.links.product_discovery.title", icon: Telescope, roles: ALL },
    ],
  },
];

const SidebarLabel = ({ children }: { children: React.ReactNode }) => (
  <p className="px-3 pb-1.5 pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground rtl:tracking-normal">
    {children}
  </p>
);

export function MainLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useTranslation();
  const role = user?.posRole;

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    if (!(pathname === item.href || pathname.startsWith(`${item.href}/`))) return false;
    return !item.excludes?.some((p) => pathname.startsWith(p));
  };

  const sections = NAV.map((s) => ({
    ...s,
    items: s.items.filter((i) => role && i.roles.includes(role)),
  })).filter((s) => s.items.length > 0);

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        <SidebarRail />
        <SidebarHeader className="px-4 pb-2 pt-5">
          <Link href="/pos" aria-label={t("sidebar.brand")} className="flex items-center gap-2">
            <BlinkWordmark className="h-8 w-auto" />
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase text-primary rtl:tracking-normal">
              POS
            </span>
          </Link>
        </SidebarHeader>
        <SidebarSeparator className="my-2" />

        <SidebarContent className="px-2">
          <SidebarMenu>
            {sections.map((section, i) => (
              <div key={section.labelKey ?? i}>
                {i > 0 && <SidebarSeparator className="my-2" />}
                {section.labelKey && <SidebarLabel>{t(section.labelKey as never)}</SidebarLabel>}
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const label = t(item.labelKey as never);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton asChild isActive={isActive(item)} tooltip={label}>
                        <Link href={item.href}>
                          <Icon />
                          {label}
                          {item.href === "/orders" && <OrdersNavBadge />}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </div>
            ))}
          </SidebarMenu>
        </SidebarContent>
      </Sidebar>
      {/* `min-w-0` stops one wide child (a table, a tab strip) from stretching
          the whole page past the screen on a phone. */}
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/90 px-3 backdrop-blur sm:gap-4 sm:px-6">
          <SidebarTrigger />
          <Breadcrumbs />
          <div className="flex flex-1 items-center justify-end gap-1 sm:gap-2">
            {user && <StoreSwitcher user={user} />}
            {user && <OrdersHeaderLink />}
            {user && <RequiredActionsIndicator />}
            {user && <NotificationsBell />}
            <LanguageSwitcher />
            <ThemeToggle />
            {user && <LockButton />}
            {user && <UserMenu user={user} />}
          </div>
        </header>
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
