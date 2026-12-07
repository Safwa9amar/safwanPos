// Quick actions shared by the ⌘K palette and the header "Create" menu, role-filtered
// with the same lists as src/lib/nav-model.ts / src/middleware.ts.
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

import type { PosRole } from "@/lib/blink/types/core";

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
const ADMIN: PosRole[] = ["owner", "manager"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];
const OWNER: PosRole[] = ["owner"];

/** Sections of the header "Create" menu, in display order. */
export const QUICK_CREATE_GROUPS = ["sell", "products", "buying", "money", "more"] as const;
export type QuickCreateGroup = (typeof QUICK_CREATE_GROUPS)[number];

export interface SearchActionDef {
  id: string;
  /** i18n key (`search.actions.*`). */
  labelKey: string;
  icon: LucideIcon;
  roles: PosRole[];
  /** Navigates here… */
  href?: string;
  /** …or runs this. */
  run?: "lock" | "support";
  /** Section in the header "Create" menu; actions without one (lock) stay palette-only. */
  group?: QuickCreateGroup;
}

export const SEARCH_ACTIONS: SearchActionDef[] = [
  { id: "new_sale", labelKey: "search.actions.new_sale", icon: ShoppingCart, roles: ALL, href: "/pos", group: "sell" },
  { id: "new_customer", labelKey: "search.actions.new_customer", icon: UserPlus, roles: ALL, href: "/customers?new=1", group: "sell" },
  { id: "add_product", labelKey: "search.actions.add_product", icon: Package, roles: ALL, href: "/inventory?new=1", group: "products" },
  {
    id: "from_library",
    labelKey: "search.actions.from_library",
    icon: BookOpen,
    roles: ALL,
    href: "/product-discovery",
    group: "products",
  },
  { id: "create_pack", labelKey: "search.actions.create_pack", icon: Boxes, roles: ADMIN, href: "/packs?new=1", group: "products" },
  {
    id: "new_purchase_order",
    labelKey: "search.actions.new_purchase_order",
    icon: Truck,
    roles: ALL,
    href: "/suppliers/new-purchase-order",
    group: "buying",
  },
  { id: "scan_invoice", labelKey: "search.actions.scan_invoice", icon: ScanLine, roles: ADMIN, href: "/purchases?scan=1", group: "buying" },
  {
    id: "direct_purchase",
    labelKey: "search.actions.direct_purchase",
    icon: ShoppingBag,
    roles: ALL,
    href: "/purchases?new=1",
    group: "buying",
  },
  { id: "new_supplier", labelKey: "search.actions.new_supplier", icon: Users, roles: ALL, href: "/suppliers?new=1", group: "buying" },
  { id: "add_expense", labelKey: "search.actions.add_expense", icon: Landmark, roles: ADMIN_REPAIR, href: "/expenses?new=1", group: "money" },
  { id: "add_income", labelKey: "search.actions.add_income", icon: HandCoins, roles: ADMIN_REPAIR, href: "/income?new=1", group: "money" },
  { id: "new_repair", labelKey: "search.actions.new_repair", icon: Wrench, roles: ADMIN_REPAIR, href: "/repairs?new=1", group: "more" },
  { id: "create_store", labelKey: "search.actions.create_store", icon: Building2, roles: OWNER, href: "/stores/new", group: "more" },
  { id: "support", labelKey: "search.actions.support", icon: Headset, roles: OWNER, run: "support" },
  { id: "lock_till", labelKey: "search.actions.lock_till", icon: Lock, roles: ALL, run: "lock" },
];

export function actionsForRole(role: PosRole | null | undefined): SearchActionDef[] {
  if (!role) return [];
  // Actions of a switched-off feature (e.g. "New repair") never show.
  const enabled = (a: SearchActionDef) => !a.href || isRouteEnabled(a.href.split("?")[0]);
  return SEARCH_ACTIONS.filter((a) => a.roles.includes(role) && enabled(a));
}

/** The header "Create" menu: the role's actions that have a section, grouped in display order. */
export function quickCreateSections(role: PosRole | null | undefined): { group: QuickCreateGroup; actions: SearchActionDef[] }[] {
  const actions = actionsForRole(role).filter((a) => a.group);
  return QUICK_CREATE_GROUPS.map((group) => ({ group, actions: actions.filter((a) => a.group === group) })).filter(
    (s) => s.actions.length > 0
  );
}
