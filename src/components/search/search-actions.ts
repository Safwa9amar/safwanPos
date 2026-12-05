// The palette's quick actions, role-filtered with the same lists as
// src/lib/nav-model.ts / src/middleware.ts.
import { isRouteEnabled } from "@/lib/features";
import {
  Boxes,
  Building2,
  Landmark,
  Lock,
  Package,
  ScanLine,
  ShoppingCart,
  Truck,
  UserPlus,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import type { PosRole } from "@/lib/blink/types/core";

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
const ADMIN: PosRole[] = ["owner", "manager"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];
const OWNER: PosRole[] = ["owner"];

export interface SearchActionDef {
  id: string;
  /** i18n key (`search.actions.*`). */
  labelKey: string;
  icon: LucideIcon;
  roles: PosRole[];
  /** Navigates here… */
  href?: string;
  /** …or runs this. */
  run?: "lock";
}

export const SEARCH_ACTIONS: SearchActionDef[] = [
  { id: "new_sale", labelKey: "search.actions.new_sale", icon: ShoppingCart, roles: ALL, href: "/pos" },
  { id: "add_product", labelKey: "search.actions.add_product", icon: Package, roles: ALL, href: "/inventory?new=1" },
  { id: "new_customer", labelKey: "search.actions.new_customer", icon: UserPlus, roles: ALL, href: "/customers?new=1" },
  { id: "new_repair", labelKey: "search.actions.new_repair", icon: Wrench, roles: ADMIN_REPAIR, href: "/repairs?new=1" },
  {
    id: "new_purchase_order",
    labelKey: "search.actions.new_purchase_order",
    icon: Truck,
    roles: ALL,
    href: "/suppliers/new-purchase-order",
  },
  {
    id: "scan_invoice",
    labelKey: "search.actions.scan_invoice",
    icon: ScanLine,
    roles: ADMIN,
    href: "/purchases?scan=1",
  },
  { id: "create_pack", labelKey: "search.actions.create_pack", icon: Boxes, roles: ADMIN, href: "/packs?new=1" },
  { id: "add_expense", labelKey: "search.actions.add_expense", icon: Landmark, roles: ADMIN_REPAIR, href: "/expenses?new=1" },
  { id: "create_store", labelKey: "search.actions.create_store", icon: Building2, roles: OWNER, href: "/stores/new" },
  { id: "lock_till", labelKey: "search.actions.lock_till", icon: Lock, roles: ALL, run: "lock" },
];

export function actionsForRole(role: PosRole | null | undefined): SearchActionDef[] {
  // Actions of a switched-off feature (e.g. "New repair") never show.
  const enabled = (a: SearchActionDef) => !a.href || isRouteEnabled(a.href.split("?")[0]);
  if (!role) return ([]).filter(enabled);
  return SEARCH_ACTIONS.filter((a) => a.roles.includes(role));
}
