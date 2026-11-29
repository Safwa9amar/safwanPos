"use client";

import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiStoreDriver } from "@/lib/blink/types/riders";
import { driverBadge, formatDzPhone, type DriverBadge } from "@/lib/riders";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./person-avatar";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const BADGE: Record<DriverBadge, string> = {
  active: "border-transparent bg-success/15 text-success",
  on_delivery: "border-transparent bg-accent text-primary",
  invited: "border-transparent bg-warning/20 text-warning-foreground dark:text-warning",
  offline: "border-transparent bg-muted text-muted-foreground",
};

export function DriverStatusBadge({ driver }: { driver: Pick<ApiStoreDriver, "status" | "on_delivery"> }) {
  const { t } = useTranslation();
  const key = driverBadge(driver);
  return (
    <Badge className={cn("whitespace-nowrap", BADGE[key])}>{(t as unknown as Tx)(`riders.status.${key}`)}</Badge>
  );
}

export function vehicleLabel(tx: Tx, vehicle: string | null): string | null {
  if (!vehicle) return null;
  return tx(`riders.vehicle.${vehicle}`, { defaultValue: vehicle.charAt(0).toUpperCase() + vehicle.slice(1) });
}

/** One driver of the store: photo, name, phone, vehicle, deliveries and status. */
export function DriverRow({ driver, onOpen }: { driver: ApiStoreDriver; onOpen: () => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const sub = [
    vehicleLabel(tx, driver.vehicle_type) ?? tx("riders.no_vehicle"),
    driver.plate_number || tx("riders.no_plate"),
    tx("riders.deliveries_count", { count: driver.deliveries }),
  ].join(" · ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-start transition-colors hover:bg-muted/40"
    >
      <PersonAvatar name={driver.full_name} uri={driver.avatar} className="h-12 w-12" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{driver.full_name}</p>
        {driver.phone && (
          <p className="text-xs text-muted-foreground" dir="ltr">
            {formatDzPhone(driver.phone)}
          </p>
        )}
        <p className="truncate text-xs text-muted-foreground">{sub}</p>
      </div>
      <DriverStatusBadge driver={driver} />
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" />
    </button>
  );
}
