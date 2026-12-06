"use client";

import { Clock } from "lucide-react";
import { useEffect, useState } from "react";

import { useServicesOnline } from "@/components/services/online-action";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import { cn } from "@/lib/utils";

export type AsOfKind = "amount" | "balance" | "status" | "earnings" | "catalog";

/** "12 Dec 2026, 14:20" in the app language. */
export function formatAsOf(iso: string, language: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(toLocaleTag(language), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * The plain-words line that sits NEXT TO a money figure shown from the copy saved on this PC: "As of <date and time> — connect to
 * the internet for the current amount." A balance, an amount due or a payment status can be wrong by the time it is read offline,
 * so the top-of-page `SavedDataNote` alone is not enough. Renders nothing while the page shows a fresh answer.
 */
export function AsOfNote({ savedAt, fromCache, kind = "amount", className }: { savedAt: string | null | undefined; fromCache: boolean; kind?: AsOfKind; className?: string }) {
  const { t, language } = useTranslation();
  const online = useServicesOnline();
  // Known offline (not merely "not checked yet"): the connection can drop AFTER a successful fetch, when `fromCache` is still false,
  // and the figure on screen is then as old as its saved time.
  const connectivity = useSync().state.connectivity;
  const offline = connectivity === "offline";
  // Not checked yet: treated like online (no flash at start-up); the warning comes only if the stored copy is still there after a moment.
  const checking = connectivity === "unknown";
  // Online, the stored copy is on screen only until the fresh answer lands (a moment): do not flash a warning at every page load.
  // If it is still the stored copy after a second and a half, the fetch failed and the warning is due.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!fromCache) {
      setLate(false); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const id = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(id);
  }, [fromCache]);
  if (!savedAt) return null;
  if (!offline && (!fromCache || ((online || checking) && !late))) return null;
  return (
    <p className={cn("flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-foreground", className)} role="status">
      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{String(t(`services.asOf.${kind}` as never, { when: formatAsOf(savedAt, language) } as never))}</span>
    </p>
  );
}
