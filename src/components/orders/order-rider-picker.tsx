"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, RefreshCw, Send, Users } from "lucide-react";

import { assignOrderRider, getOrderRiders } from "@/app/orders/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiAssignableRider, ApiOrderRiders, AssignMode } from "@/lib/blink/types/orders";
import { blinkCandidates, canRequestRider, isAsked, riderRequestErrorKey, sortOwnRiders } from "@/lib/order-delivery";
import type { OrderView } from "@/lib/orders";
import { playSound } from "@/lib/sounds";
import { AssignableRiderCard } from "./assignable-rider-card";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * The app's "Find a Blink rider" (mode blink) and "My riders" (mode own) screens in one pane.
 * Sending only REQUESTS a rider with the Blink app; the order is theirs once they accept. An own
 * driver without the app is assigned at once.
 */
export function OrderRiderPicker({
  order,
  mode,
  onBack,
  onDone,
}: {
  order: OrderView;
  mode: AssignMode;
  onBack: () => void;
  /** After a request / assignment went through (or the order changed meanwhile). */
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [riders, setRiders] = useState<ApiOrderRiders | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await getOrderRiders(order.id);
    setLoading(false);
    if ("riders" in res) {
      setRiders(res.riders);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [order.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const asked = useCallback((r: ApiAssignableRider) => isAsked(r, order), [order]);
  const ok = useCallback((r: ApiAssignableRider) => canRequestRider(r, asked(r)), [asked]);

  const blink = useMemo(() => (riders ? blinkCandidates(riders) : null), [riders]);
  const own = useMemo(() => (riders ? sortOwnRiders(riders.own) : []), [riders]);
  const listed = useMemo(
    () => (mode === "blink" ? [...(blink?.suggested ? [blink.suggested] : []), ...(blink?.others ?? [])] : own),
    [mode, blink, own]
  );

  // Preselect the nearest available (Blink: the server's suggestion; own: first available).
  useEffect(() => {
    if (!riders) return;
    const current = listed.find((r) => r.id === selected);
    if (current && ok(current)) return;
    const pick =
      mode === "blink"
        ? blink?.suggested && ok(blink.suggested) && !blink.suggested.declined
          ? blink.suggested
          : null
        : own.find((r) => ok(r) && !r.declined) ?? null;
    setSelected(pick?.id ?? null);
  }, [riders, listed, selected, mode, blink, own, ok]);

  const chosen = listed.find((r) => r.id === selected) ?? null;
  const canSend = mode === "own" ? !!chosen : !!chosen || !!blink?.suggested;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const res = await assignOrderRider(order.id, mode, chosen?.id);
    setSending(false);
    if ("error" in res) {
      playSound("error");
      const key = riderRequestErrorKey(res.status, res.error);
      toast({
        variant: "destructive",
        title: tx("orders.action_failed"),
        description: key ? tx(`orders.request.${key}`) : res.error,
      });
      // The rider list / order moved on: refresh both.
      void load();
      if (key === "changed" || key === "has_rider") onDone();
      return;
    }
    playSound("success");
    onDone();
  };

  const title = mode === "blink" ? tx("orders.assign.blink_title") : tx("orders.riders.my_title");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label={tx("orders.back")}>
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
        </Button>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">{tx("orders.order_ref", { ref: order.ref })}</p>
        </div>
        <Button variant="outline" size="icon" onClick={() => void load()} aria-label={tx("orders.refresh")}>
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
        </Button>
      </div>

      {loading && !riders ? (
        <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" aria-label={tx("orders.loading")} />
      ) : error && !riders ? (
        <div className="space-y-2 py-6 text-center text-sm">
          <p className="text-muted-foreground">{tx("orders.riders.load_error")}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {tx("orders.retry")}
          </Button>
        </div>
      ) : mode === "own" && own.length === 0 ? (
        <div className="empty-state flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <Users className="h-8 w-8" />
          <p className="max-w-xs">{tx("orders.riders.none_own")}</p>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/riders">{tx("orders.riders.manage")}</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {mode === "own" && <p className="text-xs text-muted-foreground">{tx("orders.assign.request_note")}</p>}
          {mode === "blink" && !blink?.suggested && (
            <p className="py-2 text-center text-sm text-muted-foreground">{tx("orders.find.none")}</p>
          )}
          {mode === "blink" && blink?.suggested && (
            <AssignableRiderCard
              rider={blink.suggested}
              matched={ok(blink.suggested) && !blink.suggested.declined}
              asked={asked(blink.suggested)}
              selected={selected === blink.suggested.id}
              disabled={!ok(blink.suggested)}
              onSelect={() => setSelected(blink.suggested!.id)}
            />
          )}
          {mode === "blink" && (blink?.others.length ?? 0) > 0 && (
            <p className="pt-2 text-xs font-bold uppercase text-muted-foreground">{tx("orders.find.others")}</p>
          )}
          {(mode === "blink" ? (blink?.others ?? []) : own).map((r) => (
            <AssignableRiderCard
              key={r.id}
              rider={r}
              asked={asked(r)}
              selected={selected === r.id}
              disabled={!ok(r)}
              onSelect={() => setSelected(r.id)}
            />
          ))}
        </div>
      )}

      <Button className="w-full" disabled={!canSend || sending || loading} onClick={() => void send()}>
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 rtl:-scale-x-100" />}
        {chosen
          ? tx(mode === "own" && chosen.kind === "external" ? "orders.riders.assign_name" : "orders.riders.request_name", {
              name: chosen.name,
            })
          : mode === "blink" && blink?.suggested
            ? tx("orders.find.auto_match")
            : tx("orders.riders.choose")}
      </Button>
    </div>
  );
}
