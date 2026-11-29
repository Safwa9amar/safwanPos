"use client";

import { Check } from "lucide-react";

import { PersonAvatar } from "@/components/riders/person-avatar";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiAssignableRider } from "@/lib/blink/types/orders";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const STATUS_STYLE = {
  available: "border-transparent bg-success/15 text-success",
  busy: "border-transparent bg-warning/20 text-warning-foreground dark:text-warning",
  offline: "border-transparent bg-muted text-muted-foreground",
} as const;

export function riderVehicleLabel(tx: Tx, vehicle: string | null): string | null {
  if (!vehicle) return null;
  return tx(`riders.vehicle.${vehicle}`, { defaultValue: vehicle.charAt(0).toUpperCase() + vehicle.slice(1) });
}

/** One rider the store can ask: photo, vehicle, deliveries, distance and whether they can take the order now. */
export function AssignableRiderCard({
  rider,
  selected,
  matched,
  asked,
  disabled,
  onSelect,
}: {
  rider: ApiAssignableRider;
  selected: boolean;
  /** The server's auto-matched nearest rider. */
  matched?: boolean;
  /** This order's live request waits for them. */
  asked: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const status = STATUS_STYLE[rider.status] ? rider.status : "offline";
  const sub = [
    riderVehicleLabel(tx, rider.vehicle_type),
    rider.kind === "external" ? tx("riders.own_tag") : tx("orders.detail.blink_rider"),
    tx("orders.riders.deliveries", { count: rider.deliveries }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "w-full rounded-2xl border bg-card p-3 text-start transition-colors disabled:opacity-60",
        selected ? "border-primary bg-accent/40 ring-1 ring-primary" : "hover:bg-muted/40"
      )}
    >
      {matched && (
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase text-muted-foreground">
          <span>{tx("orders.find.nearest")}</span>
          <Badge className="border-transparent bg-accent text-primary">{tx("orders.find.auto_matched")}</Badge>
        </div>
      )}
      <div className="flex items-center gap-3">
        <PersonAvatar name={rider.name} uri={rider.avatar} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold">{rider.name}</span>
            <Badge className={cn("whitespace-nowrap", STATUS_STYLE[status])}>{tx(`orders.riders.status.${status}`)}</Badge>
            {asked ? (
              <Badge variant="outline">{tx("orders.riders.requested")}</Badge>
            ) : rider.declined ? (
              <Badge variant="outline" className="text-destructive">
                {tx("orders.riders.declined")}
              </Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-muted-foreground">{sub}</p>
        </div>
        {rider.distance_km != null && (
          <div className="shrink-0 text-end">
            <p className="font-bold tabular-nums text-primary" dir="ltr">
              {rider.distance_km.toFixed(1)} km
            </p>
            {rider.eta_min != null && (
              <p className="text-xs text-muted-foreground tabular-nums" dir="ltr">
                ~{rider.eta_min} min
              </p>
            )}
          </div>
        )}
        {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
      </div>
      {matched && <p className="mt-2 text-xs text-muted-foreground">{tx("orders.find.matched_note")}</p>}
    </button>
  );
}
