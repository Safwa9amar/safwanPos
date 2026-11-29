"use client";

import { useOrdersCount } from "./use-orders-count";

/** Count bubble beside the "Orders" sidebar entry (silent — the header link rings). */
export function OrdersNavBadge() {
  const pending = useOrdersCount()?.pending ?? 0;
  if (pending <= 0) return null;
  return (
    <span className="ms-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground group-data-[collapsible=icon]:hidden">
      {pending > 99 ? "99+" : pending}
    </span>
  );
}
