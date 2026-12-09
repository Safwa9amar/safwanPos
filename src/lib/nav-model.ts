// The POS sidebar's information architecture: the everyday pages (always visible, one click),
// the management areas (accordions) and Settings at the bottom; the permission each page needs
// (the route gate of src/lib/permissions.ts) and the live counter each one shows.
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
  FileText,
  History,
  Landmark,
  LayoutGrid,
  LineChart,
  Library,
  Lightbulb,
  Package,
  PackageCheck,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Settings,
  Smartphone,
  ShoppingBag,
  ScanBarcode,
  ShoppingCart,
  Tags,
  Timer,
  Store,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Vault,
  Wallet,
  WifiOff,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { FEATURES, isRouteEnabled, type Features } from "@/lib/features";
import { ruleAllows, ruleForPath, type PermRule, type PermSubject } from "@/lib/permissions";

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
  /** What the page needs; default = the route gate of its path (`ROUTE_RULES`), so the menu never offers a page that refuses. */
  permission?: PermRule;
  /** Only this exact path (plus `also`) lights the page. */
  exact?: boolean;
  /** Other path prefixes that belong to this page. */
  also?: string[];
  counter?: NavCounter;
  /** Sub-heading inside a long area (shown when the role's pages span more than one group). */
  group?: "store" | "device" | "sell" | "delivery" | "blink_money";
}

export type NavAreaId = "daily" | "flexy" | "online" | "overview" | "money" | "catalog" | "repairs" | "settings";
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

export const NAV_AREAS: NavArea[] = [
  {
    // What the shop itself opens all day: never behind an accordion.
    id: "daily",
    flat: true,
    labelKey: "sidebar.area.daily",
    icon: ShoppingBag,
    pages: [
      { href: "/home", labelKey: "sidebar.dashboard", icon: LayoutGrid, exact: true },
      { href: "/pos", labelKey: "sidebar.pos_screen", icon: ShoppingCart, exact: true },
      { href: "/inventory", labelKey: "sidebar.products", icon: Package, exact: true, counter: { key: "low_stock", tone: "amber" } },
      { href: "/customers", labelKey: "sidebar.customers_debts", icon: Users, counter: { key: "customers_owing", tone: "grey" } },
      { href: "/suppliers", labelKey: "sidebar.suppliers_purchases", icon: Truck, also: ["/purchases"] },
      { href: "/reports/history", labelKey: "sidebar.sales_history", icon: History },
      { href: "/invoices", labelKey: "sidebar.invoices", icon: FileText },
    ],
  },
  {
    // Mobile top-ups and prepaid cards through Chargily Pro. Shown only when the server has Flexy switched on.
    id: "flexy",
    labelKey: "sidebar.area.flexy",
    icon: Smartphone,
    requires: "flexy",
    pages: [
      { href: "/flexy", labelKey: "sidebar.flexy", icon: Smartphone, exact: true },
      { href: "/flexy/history", labelKey: "sidebar.flexy_history", icon: History },
      { href: "/flexy/wallet", labelKey: "sidebar.flexy_wallet", icon: Wallet },
    ],
  },
  {
    id: "repairs",
    labelKey: "sidebar.area.repairs",
    icon: Wrench,
    counter: { key: "repairs_ready", tone: "grey" },
    pages: [
      { href: "/repairs", labelKey: "sidebar.repairs", icon: Wrench, counter: { key: "repairs_ready", tone: "grey" } },
      { href: "/repairs/purchases", labelKey: "sidebar.repair_purchases", icon: ScanLine },
      { href: "/repairs/stats", labelKey: "sidebar.repair_stats", icon: ChartColumn },
    ],
  },
  {
    // Everything about selling on the Blink app, in one place: what is sold and at what price, who delivers it,
    // and the money that goes between the shop and Blink.
    id: "online",
    labelKey: "sidebar.area.blink",
    icon: Globe,
    counter: { key: "orders_pending", tone: "red" },
    pages: [
      { href: "/online", labelKey: "sidebar.online_home", icon: LayoutGrid, exact: true, group: "sell" },
      { href: "/orders", labelKey: "sidebar.orders_short", icon: PackageCheck, counter: { key: "orders_pending", tone: "red" }, group: "sell" },
      { href: "/pricing", labelKey: "sidebar.online_prices", icon: Tags, group: "sell" },
      { href: "/packs", labelKey: "sidebar.online_packs", icon: Boxes, counter: { key: "packs_in_review", tone: "grey" }, group: "sell" },
      { href: "/store/riders", labelKey: "sidebar.riders", icon: Bike, group: "delivery" },
      { href: "/store?tab=delivery", labelKey: "sidebar.delivery_settings", icon: Timer, group: "delivery" },
      { href: "/store/customers", labelKey: "sidebar.private_customers", icon: UserCheck, group: "delivery" },
      { href: "/blink-cash", labelKey: "sidebar.blink_cash", icon: CreditCard, group: "blink_money" },
      { href: "/earnings", labelKey: "sidebar.earnings", icon: Coins, group: "blink_money" },
    ],
  },
  {
    // The figures: how the shop is doing.
    id: "overview",
    labelKey: "sidebar.area.overview",
    icon: BarChart3,
    pages: [
      { href: "/dashboard", labelKey: "sidebar.store_dashboard", icon: LineChart },
      { href: "/stats", labelKey: "sidebar.stats", icon: BarChart3 },
      { href: "/reports", labelKey: "sidebar.ai_reports", icon: Bot, exact: true, also: ["/reports/ai-history"] },
      { href: "/strategy", labelKey: "sidebar.strategy", icon: Lightbulb },
    ],
  },
  {
    // The shop's own money (what goes between the shop and Blink is in the Blink area).
    id: "money",
    labelKey: "sidebar.area.money",
    icon: Wallet,
    pages: [
      { href: "/income", labelKey: "sidebar.income", icon: Banknote },
      { href: "/expenses", labelKey: "sidebar.expenses", icon: Landmark },
      { href: "/cash-sessions", labelKey: "sidebar.cash_drawer", icon: Vault },
      { href: "/debts", labelKey: "sidebar.debts", icon: HandCoins, counter: { key: "customers_owing", tone: "grey" } },
      { href: "/zakat", labelKey: "sidebar.zakat", icon: HandHeart },
    ],
  },
  {
    id: "catalog",
    labelKey: "sidebar.area.catalog",
    icon: Library,
    pages: [
      { href: "/packs/till", labelKey: "sidebar.till_packs", icon: Boxes },
      { href: "/product-discovery", labelKey: "sidebar.library", icon: Library },
      { href: "/inventory/categories", labelKey: "sidebar.categories", icon: Tags },
    ],
  },
  {
    id: "settings",
    bottom: true,
    labelKey: "sidebar.area.settings",
    icon: Settings,
    counter: { key: "sync_review", tone: "amber" },
    pages: [
      { href: "/stores", labelKey: "sidebar.my_stores", icon: Building2, group: "store" },
      { href: "/store", labelKey: "sidebar.store_settings", icon: Store, group: "store" },
      { href: "/settings/users", labelKey: "sidebar.staff", icon: UserCog, group: "store" },
      { href: "/settings/invoice", labelKey: "sidebar.invoice", icon: ReceiptText, group: "store" },
      { href: "/settings/till", labelKey: "sidebar.till_settings", icon: ScanBarcode, group: "store" },
      { href: "/settings/sync", labelKey: "sidebar.sync", icon: RefreshCw, group: "device" },
      { href: "/settings/sync/review", labelKey: "sidebar.sync_review", icon: ClipboardCheck, counter: { key: "sync_review", tone: "amber" }, group: "device" },
      { href: "/settings/offline", labelKey: "sidebar.offline", icon: WifiOff, group: "device" },
      { href: "/settings/backup", labelKey: "sidebar.backup", icon: DatabaseBackup, group: "device" },
      { href: "/settings/shortcuts", labelKey: "sidebar.shortcuts", icon: Keyboard, group: "device" },
      { href: "/settings", labelKey: "sidebar.general_settings", icon: Settings, exact: true, also: ["/settings/profile"], group: "device" },
    ],
  },
];

/** What the server reports as switched on (GET /pos/nav). Absent = off. */
export type NavCapabilities = { flexy?: boolean };

/** The permission a page needs: its own, else the route gate of its path. */
export const pagePermission = (p: NavPage): PermRule => (p.permission !== undefined ? p.permission : ruleForPath(p.href.split("?")[0]) ?? null);

/** The areas and pages this person may open (areas left with no page are dropped). `who` = a user, or a bare role (its defaults). */
export function navForRole(
  who: PermSubject | string | undefined | null,
  features: Features = FEATURES,
  capabilities: NavCapabilities = {}
): NavArea[] {
  const subject: PermSubject | null = typeof who === "string" ? { posRole: who } : who ?? null;
  if (!subject?.posRole) return [];
  return NAV_AREAS.filter((a) => !a.requires || capabilities[a.requires]).map((a) => ({
    ...a,
    pages: a.pages.filter((p) => ruleAllows(subject, pagePermission(p)) && isRouteEnabled(p.href, features)),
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
