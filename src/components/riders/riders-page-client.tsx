"use client";

import { useCallback, useMemo, useState } from "react";
import { Bike, Loader2, Plus, RefreshCw, Search, UserPlus, X } from "lucide-react";

import { getDrivers } from "@/app/store/riders/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiStoreDriver } from "@/lib/blink/types/riders";
import { driverMatches, groupDrivers } from "@/lib/riders";
import { AddRiderDialog } from "./add-rider-dialog";
import { DriverDialog } from "./driver-dialog";
import { DriverRow } from "./driver-row";

type Tx = (k: string, o?: Record<string, unknown>) => string;

function Section({
  title,
  tag,
  count,
  sub,
  children,
}: {
  title: string;
  tag?: string;
  count: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">{title}</h2>
          {tag && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-primary">{tag}</span>}
        </div>
        <span className="text-xs text-muted-foreground">{count}</span>
      </div>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      {children}
    </section>
  );
}

/** Manage Riders: the store's Blink riders, pending invitations and in-house drivers (owner / manager). */
export function RidersPageClient({
  initialDrivers,
  initialError,
  onChanged,
}: {
  initialDrivers: ApiStoreDriver[];
  initialError: string | null;
  /** The riders changed here (invited, edited, removed): the offline layer refreshes its saved copy. */
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  // Inviting, editing and removing a rider involve a third party and the server's state: online only.
  const online = useCanActOnline();
  const [drivers, setDriversState] = useState(initialDrivers);
  const setDrivers: typeof setDriversState = (next) => {
    setDriversState(next);
    onChanged?.();
  };
  // The saved copy was refreshed in the background: follow it when its content differs.
  const [seen, setSeen] = useState(initialDrivers);
  if (seen !== initialDrivers) {
    setSeen(initialDrivers);
    if (JSON.stringify(seen) !== JSON.stringify(initialDrivers)) setDriversState(initialDrivers);
  }
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await getDrivers();
    setLoading(false);
    if ("drivers" in res) {
      setDriversState(res.drivers);
      setError(null);
    } else {
      setError(res.error);
    }
  }, []);

  const groups = useMemo(() => groupDrivers(drivers), [drivers]);
  const blink = groups.blink.filter((d) => driverMatches(d, query));
  const invited = groups.invited.filter((d) => driverMatches(d, query));
  const own = groups.external.filter((d) => driverMatches(d, query));
  const open = drivers.find((d) => d.id === openId) ?? null;
  const upsert = (d: ApiStoreDriver) =>
    setDrivers((list) => (list.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? d : x)) : [...list, d]));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{tx("riders.title")}</h1>
          <p className="text-sm text-muted-foreground">{tx("riders.row_sub")}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/15 px-3 py-1 text-xs font-semibold text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            {tx("riders.active_count", { count: groups.activeCount })}
          </span>
          <Button variant="outline" size="icon" disabled={!online} onClick={() => void reload()} aria-label={tx("riders.refresh")}>
            <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tx("riders.search_ph")}
          className="ps-9 pe-9"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            aria-label={tx("riders.clear")}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!online && <OfflineNote />}

      <Button variant="outline" className="w-full border-dashed border-primary/60 bg-accent/40 text-primary" disabled={!online} onClick={() => setAdding(true)}>
        <Plus className="h-4 w-4" />
        {tx("riders.add_new")}
      </Button>

      {error ? (
        <div className="space-y-2 rounded-2xl border border-destructive/40 p-6 text-center text-sm">
          <p className="text-muted-foreground">{error}</p>
          <Button size="sm" variant="outline" disabled={!online} onClick={() => void reload()}>
            {tx("riders.retry")}
          </Button>
        </div>
      ) : (
        <>
          <Section
            title={tx("riders.blink_section")}
            tag={tx("riders.blink_tag")}
            count={tx("riders.assigned_count", { count: groups.blink.length })}
          >
            {blink.length ? (
              <div className="space-y-2">
                {blink.map((d) => (
                  <DriverRow key={d.id} driver={d} onOpen={() => setOpenId(d.id)} />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                {query ? tx("riders.no_match") : tx("riders.no_blink")}
              </p>
            )}
          </Section>

          {invited.length > 0 && (
            <Section title={tx("riders.invited_section")} count={tx("riders.invited_count", { count: groups.invited.length })}>
              <div className="space-y-2">
                {invited.map((d) => (
                  <DriverRow key={d.id} driver={d} onOpen={() => setOpenId(d.id)} />
                ))}
              </div>
            </Section>
          )}

          {(own.length > 0 || groups.external.length > 0) && (
            <Section
              title={tx("riders.own_section")}
              tag={tx("riders.own_tag")}
              count={tx("riders.drivers_count", { count: groups.external.length })}
              sub={tx("riders.own_sub")}
            >
              {own.length ? (
                <div className="space-y-2">
                  {own.map((d) => (
                    <DriverRow key={d.id} driver={d} onOpen={() => setOpenId(d.id)} />
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                  {tx("riders.no_match")}
                </p>
              )}
            </Section>
          )}

          {drivers.length === 0 && !loading && (
            <div className="empty-state flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
              <Bike className="h-9 w-9" />
              <p className="max-w-sm text-sm">{tx("riders.empty_hint")}</p>
              <Button size="sm" disabled={!online} onClick={() => setAdding(true)}>
                <UserPlus className="h-4 w-4" />
                {tx("riders.add_new")}
              </Button>
            </div>
          )}
          {loading && drivers.length === 0 && <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />}
        </>
      )}

      <AddRiderDialog open={adding} onClose={() => setAdding(false)} drivers={drivers} onInvited={upsert} />
      <DriverDialog
        driver={open}
        onClose={() => setOpenId(null)}
        onSaved={upsert}
        onRemoved={(id) => setDrivers((list) => list.filter((d) => d.id !== id))}
      />
    </div>
  );
}
