// Quick actions shared by the ⌘K palette and the header "Create" menu, role-filtered
// by the same permission rules as src/lib/nav-model.ts / src/middleware.ts (src/lib/permissions.ts).
import { isRouteEnabled } from "@/lib/features";
import {
  BookOpen,
  Boxes,
  Building2,
  HandCoins,
  Headset,
  Landmark,
  Lock,
  Package,
  ScanLine,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserPlus,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { ruleAllows, ruleForPath, type PermRule, type PermSubject } from "@/lib/permissions";

/** Sections of the header "Create" menu, in display order. */
export const QUICK_CREATE_GROUPS = ["sell", "products", "buying", "money", "more"] as const;
export type QuickCreateGroup = (typeof QUICK_CREATE_GROUPS)[number];

export interface SearchActionDef {
  id: string;
  /** i18n key (`search.actions.*`). */
  labelKey: string;
  icon: LucideIcon;
  /** What the action needs; default = the route gate of its `href`. */
  permission?: PermRule;
  /** Navigates here… */
  href?: string;
  /** …or runs this. */
  run?: "lock" | "support";
  /** Section in the header "Create" menu; actions without one (lock) stay palette-only. */
  group?: QuickCreateGroup;
}

export const SEARCH_ACTIONS: SearchActionDef[] = [
  { id: "new_sale", labelKey: "search.actions.new_sale", icon: ShoppingCart, href: "/pos", group: "sell" },
  { id: "new_customer", labelKey: "search.actions.new_customer", icon: UserPlus, href: "/customers?new=1", group: "sell" },
  { id: "add_product", labelKey: "search.actions.add_product", icon: Package, href: "/inventory?new=1", group: "products" },
  {
    id: "from_library",
    labelKey: "search.actions.from_library",
    icon: BookOpen,
   
    href: "/product-discovery",
    group: "products",
  },
  { id: "create_pack", labelKey: "search.actions.create_pack", icon: Boxes, href: "/packs?new=1", group: "products" },
  {
    id: "new_purchase_order",
    labelKey: "search.actions.new_purchase_order",
    icon: Truck,
   
    href: "/suppliers/new-purchase-order",
    group: "buying",
  },
  { id: "scan_invoice", labelKey: "search.actions.scan_invoice", icon: ScanLine, permission: "purchases", href: "/purchases?scan=1", group: "buying" },
  {
    id: "direct_purchase",
    labelKey: "search.actions.direct_purchase",
    icon: ShoppingBag,
   
    href: "/purchases?new=1",
    group: "buying",
  },
  { id: "new_supplier", labelKey: "search.actions.new_supplier", icon: Users, href: "/suppliers?new=1", group: "buying" },
  { id: "add_expense", labelKey: "search.actions.add_expense", icon: Landmark, href: "/expenses?new=1", group: "money" },
  { id: "add_income", labelKey: "search.actions.add_income", icon: HandCoins, href: "/income?new=1", group: "money" },
  { id: "new_repair", labelKey: "search.actions.new_repair", icon: Wrench, href: "/repairs?new=1", group: "more" },
  { id: "create_store", labelKey: "search.actions.create_store", icon: Building2, href: "/stores/new", group: "more" },
  { id: "support", labelKey: "search.actions.support", icon: Headset, permission: "owner", run: "support" },
  { id: "lock_till", labelKey: "search.actions.lock_till", icon: Lock, permission: null, run: "lock" },
];

/** The rule an action is gated by. */
export const actionPermission = (a: SearchActionDef): PermRule =>
  a.permission !== undefined ? a.permission : a.href ? ruleForPath(a.href.split("?")[0]) ?? null : null;

export function actionsForRole(who: PermSubject | string | null | undefined): SearchActionDef[] {
  const subject: PermSubject | null = typeof who === "string" ? { posRole: who } : who ?? null;
  if (!subject?.posRole) return [];
  // Actions of a switched-off feature (e.g. "New repair") never show.
  const enabled = (a: SearchActionDef) => !a.href || isRouteEnabled(a.href.split("?")[0]);
  return SEARCH_ACTIONS.filter((a) => ruleAllows(subject, actionPermission(a)) && enabled(a));
}

/** The header "Create" menu: the person's actions that have a section, grouped in display order. */
export function quickCreateSections(who: PermSubject | string | null | undefined): { group: QuickCreateGroup; actions: SearchActionDef[] }[] {
  const actions = actionsForRole(who).filter((a) => a.group);
  return QUICK_CREATE_GROUPS.map((group) => ({ group, actions: actions.filter((a) => a.group === group) })).filter(
    (s) => s.actions.length > 0
  );
}
