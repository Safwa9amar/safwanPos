// The POS sidebar's information architecture: the everyday pages (always visible, one click),
// the management areas (accordions) and Settings at the bottom; the till roles that may open
// each page (mirrors the gates in src/middleware.ts) and the live counter each one shows.
// An area left with a single page for a role is shown as a direct link. Pure, so it is unit-tested.
import {
  Banknote,
  BarChart3,
  Bike,
  Bot,
  Building2,
  Coins,
  CreditCard,
  Boxes,
  ClipboardCheck,
  DatabaseBackup,
  ChartColumn,
  Globe,
  HandCoins,
  Keyboard,
  HandHeart,
  History,
  Landmark,
  LayoutGrid,
  LineChart,
  Library,
  Lightbulb,
  Package,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Settings,
  Smartphone,
  ShoppingBag,
  ShoppingCart,
  Tags,
  Timer,
  Store,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  WifiOff,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import type { PosRole } from "@/lib/blink/types/core";
import { FEATURES, isRouteEnabled, type Features } from "@/lib/features";

export type NavCounterKey = "orders_pending" | "low_stock" | "packs_in_review" | "customers_owing" | "repairs_ready" | "sync_review";
export type CounterTone = "red" | "amber" | "grey";
export interface NavCounter {
  key: NavCounterKey;
  tone: CounterTone;
}

export interface NavPage {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  roles: PosRole[];
  /** Only this exact path (plus `also`) lights the page. */
  exact?: boolean;
  /** Other path prefixes that belong to this page. */
  also?: string[];
  counter?: NavCounter;
  /** Sub-heading inside a long area (shown when the role's pages span more than one group). */
  group?: "store" | "device";
}

export type NavAreaId = "daily" | "flexy" | "overview" | "money" | "catalog" | "delivery" | "repairs" | "settings";
export interface NavArea {
  id: NavAreaId;
  /** Its pages are always visible, one click each (no accordion): the everyday list at the top. */
  flat?: boolean;
  /** Sits at the bottom of the sidebar, above the user. */
  bottom?: boolean;
  /** Server-side capability that must be on (GET /pos/nav) for the area to show. */
  requires?: "flexy";
  labelKey: string;
  icon: LucideIcon;
  pages: NavPage[];
  counter?: NavCounter;
}

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
const ADMIN: PosRole[] = ["owner", "manager"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];
const OWNER: PosRole[] = ["owner"];
const TILL: PosRole[] = ["owner", "manager", "cashier"];

export const NAV_AREAS: NavArea[] = [
  {
    // What a shop opens all day: never behind an accordion.
    id: "daily",
    flat: true,
    labelKey: "sidebar.area.daily",
    icon: ShoppingBag,
    pages: [
      { href: "/pos", labelKey: "sidebar.pos_screen", icon: ShoppingCart, roles: ALL, exact: true },
      { href: "/orders", labelKey: "sidebar.area.online", icon: Globe, roles: ALL, counter: { key: "orders_pending", tone: "red" } },
      { href: "/inventory", labelKey: "sidebar.products", icon: Package, roles: ALL, counter: { key: "low_stock", tone: "amber" } },
      { href: "/customers", labelKey: "sidebar.customers_debts", icon: Users, roles: ALL, counter: { key: "customers_owing", tone: "grey" } },
      { href: "/suppliers", labelKey: "sidebar.suppliers_purchases", icon: Truck, roles: ALL, also: ["/purchases"] },
      { href: "/reports/history", labelKey: "sidebar.sales_history", icon: History, roles: ADMIN_REPAIR },
    ],
  },
  {
    // Mobile top-ups and prepaid cards through Chargily Pro. Shown only when the server has Flexy switched on.
    id: "flexy",
    labelKey: "sidebar.area.flexy",
    icon: Smartphone,
    requires: "flexy",
    pages: [
      { href: "/flexy", labelKey: "sidebar.flexy", icon: Smartphone, roles: TILL, exact: true },
      { href: "/flexy/history", labelKey: "sidebar.flexy_history", icon: History, roles: TILL },
      { href: "/flexy/wallet", labelKey: "sidebar.flexy_wallet", icon: Wallet, roles: OWNER },
    ],
  },
  {
    id: "repairs",
    labelKey: "sidebar.area.repairs",
    icon: Wrench,
    counter: { key: "repairs_ready", tone: "grey" },
    pages: [
      { href: "/repairs", labelKey: "sidebar.repairs", icon: Wrench, roles: ADMIN_REPAIR, counter: { key: "repairs_ready", tone: "grey" } },
      { href: "/repairs/purchases", labelKey: "sidebar.repair_purchases", icon: ScanLine, roles: ADMIN_REPAIR },
      { href: "/repairs/stats", labelKey: "sidebar.repair_stats", icon: ChartColumn, roles: ADMIN_REPAIR },
    ],
  },
  {
    // The figures: how the shop is doing.
    id: "overview",
    labelKey: "sidebar.area.overview",
    icon: BarChart3,
    pages: [
      { href: "/home", labelKey: "sidebar.dashboard", icon: LayoutGrid, roles: ALL, exact: true },
      { href: "/dashboard", labelKey: "sidebar.store_dashboard", icon: LineChart, roles: ADMIN },
      { href: "/stats", labelKey: "sidebar.stats", icon: BarChart3, roles: ADMIN_REPAIR },
      { href: "/reports", labelKey: "sidebar.ai_reports", icon: Bot, roles: ADMIN_REPAIR, exact: true, also: ["/reports/ai-history"] },
      { href: "/strategy", labelKey: "sidebar.strategy", icon: Lightbulb, roles: ADMIN },
    ],
  },
  {
    id: "money",
    labelKey: "sidebar.area.money",
    icon: Wallet,
    pages: [
      { href: "/income", labelKey: "sidebar.income", icon: Banknote, roles: ADMIN_REPAIR },
      { href: "/expenses", labelKey: "sidebar.expenses", icon: Landmark, roles: ADMIN_REPAIR },
      { href: "/debts", labelKey: "sidebar.debts", icon: HandCoins, roles: ALL, counter: { key: "customers_owing", tone: "grey" } },
      { href: "/zakat", labelKey: "sidebar.zakat", icon: HandHeart, roles: ADMIN },
      { href: "/blink-cash", labelKey: "sidebar.blink_cash", icon: CreditCard, roles: OWNER },
      { href: "/earnings", labelKey: "sidebar.earnings", icon: Coins, roles: OWNER },
    ],
  },
  {
    id: "catalog",
    labelKey: "sidebar.area.prices",
    icon: Tags,
    counter: { key: "packs_in_review", tone: "grey" },
    pages: [
      { href: "/pricing", labelKey: "sidebar.pricing", icon: Tags, roles: ADMIN },
      { href: "/packs", labelKey: "sidebar.packs", icon: Boxes, roles: ADMIN, counter: { key: "packs_in_review", tone: "grey" } },
      { href: "/product-discovery", labelKey: "sidebar.library", icon: Library, roles: ALL },
    ],
  },
  {
    // Who delivers Blink online orders, the delivery terms, and who may order from a private store.
    id: "delivery",
    labelKey: "sidebar.area.delivery",
    icon: Bike,
    pages: [
      { href: "/store/riders", labelKey: "sidebar.riders", icon: Bike, roles: ADMIN },
      { href: "/store?tab=delivery", labelKey: "sidebar.delivery_settings", icon: Timer, roles: ADMIN },
      { href: "/store/customers", labelKey: "sidebar.private_customers", icon: UserCheck, roles: ADMIN },
    ],
  },
  {
    id: "settings",
    bottom: true,
    labelKey: "sidebar.area.settings",
    icon: Settings,
    counter: { key: "sync_review", tone: "amber" },
    pages: [
      { href: "/stores", labelKey: "sidebar.my_stores", icon: Building2, roles: OWNER, group: "store" },
      { href: "/store", labelKey: "sidebar.store_settings", icon: Store, roles: ADMIN, group: "store" },
      { href: "/settings/users", labelKey: "sidebar.staff", icon: UserCog, roles: ADMIN, group: "store" },
      { href: "/settings/invoice", labelKey: "sidebar.invoice", icon: ReceiptText, roles: ADMIN_REPAIR, group: "store" },
      { href: "/settings/sync", labelKey: "sidebar.sync", icon: RefreshCw, roles: ALL, group: "device" },
      { href: "/settings/sync/review", labelKey: "sidebar.sync_review", icon: ClipboardCheck, roles: ADMIN, counter: { key: "sync_review", tone: "amber" }, group: "device" },
      { href: "/settings/offline", labelKey: "sidebar.offline", icon: WifiOff, roles: ADMIN, group: "device" },
      { href: "/settings/backup", labelKey: "sidebar.backup", icon: DatabaseBackup, roles: OWNER, group: "device" },
      { href: "/settings/shortcuts", labelKey: "sidebar.shortcuts", icon: Keyboard, roles: ALL, group: "device" },
      { href: "/settings", labelKey: "sidebar.general_settings", icon: Settings, roles: ADMIN_REPAIR, exact: true, also: ["/settings/profile"], group: "device" },
    ],
  },
];

/** What the server reports as switched on (GET /pos/nav). Absent = off. */
export type NavCapabilities = { flexy?: boolean };

/** The areas and pages a till role may open (areas left with no page are dropped). */
export function navForRole(
  role: PosRole | undefined | null,
  features: Features = FEATURES,
  capabilities: NavCapabilities = {}
): NavArea[] {
  if (!role) return [];
  return NAV_AREAS.filter((a) => !a.requires || capabilities[a.requires]).map((a) => ({
    ...a,
    pages: a.pages.filter((p) => p.roles.includes(role) && isRouteEnabled(p.href, features)),
  })).filter(
    (a) => a.pages.length > 0
  );
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** How strongly `page` matches `path` (0 = no match); the longest match wins. */
function matchLength(page: NavPage, path: string): number {
  let best = path === page.href ? page.href.length : 0;
  const prefixes = page.exact ? page.also ?? [] : [page.href, ...(page.also ?? [])];
  for (const p of prefixes) if (under(path, p)) best = Math.max(best, p.length);
  return best;
}

/** The area and page the current route belongs to. */
export function activeLocation(
  areas: NavArea[],
  pathname: string
): { areaId: NavAreaId | null; href: string | null } {
  let hit: { areaId: NavAreaId; href: string; len: number } | null = null;
  for (const a of areas) {
    for (const p of a.pages) {
      const len = matchLength(p, pathname);
      if (len > 0 && (!hit || len > hit.len)) hit = { areaId: a.id, href: p.href, len };
    }
  }
  return hit ? { areaId: hit.areaId, href: hit.href } : { areaId: null, href: null };
}

/** Counter text: hidden at 0 / unknown, "99+" above 99. */
export function formatCount(n: number | null | undefined): string | null {
  if (!n || n <= 0) return null;
  return n > 99 ? "99+" : String(n);
}
