import { BadgeCheck, Boxes, Calculator, PackageCheck, ShieldCheck, ShoppingCart, SlidersHorizontal, Wrench, type LucideIcon } from "lucide-react";

import { presetOf, type PresetId } from "@/lib/permissions";

/** Icon of each staff type (preset), shown on the type cards and the list. */
export const PRESET_ICONS: Record<PresetId, LucideIcon> = {
  manager: ShieldCheck,
  cashier: ShoppingCart,
  senior_cashier: BadgeCheck,
  stock_keeper: Boxes,
  accountant: Calculator,
  orders_clerk: PackageCheck,
  repair: Wrench,
  custom: SlidersHorizontal,
};

/** The order the type cards are shown in. */
export const PRESET_ORDER: PresetId[] = ["manager", "cashier", "senior_cashier", "stock_keeper", "accountant", "orders_clerk", "repair", "custom"];

type T = (key: string, opts?: Record<string, unknown>) => string;

/** What to call a staff member's type: their own title, else the preset's name, else the base role's name. */
export function staffTypeLabel(t: T, staff: { role: string; title?: string | null; permissions?: Record<string, boolean> | null }): string {
  const title = (staff.title ?? "").trim();
  if (title) return title;
  const preset = presetOf(staff);
  return preset === "custom" ? t(`staff.roles.${staff.role}`) : t(`staff.type.${preset}.name`);
}
