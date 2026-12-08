"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { differenceInDays, format } from "date-fns";
import { Loader2 } from "lucide-react";

import { setBatchCost } from "@/app/inventory/stock-actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canHoldCosts } from "@/lib/offline/costs";
import { loadProductStock } from "@/lib/offline/inventory-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { MOVEMENT_REASONS, type StockBatch } from "@/lib/blink/types/inventory";
import { movementLabelKey } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { useActor } from "@/hooks/use-permission";

const ALL = "__all__";

function expiryClass(expiry: string | null): string {
  if (!expiry) return "";
  const days = differenceInDays(new Date(expiry), new Date());
  if (days < 0) return "text-destructive font-medium";
  if (days <= 30) return "text-amber-600 dark:text-amber-400 font-medium";
  return "";
}

interface Props {
  productId: string;
  /** Bump to reload (after an adjustment). */
  version: number;
  onAdjust: () => void;
}

export function ProductStockTab({ productId, version, onAdjust }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const { db } = useSync();
  const { user } = useAuth();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
  const [reason, setReason] = useState(ALL);
  const [costBatch, setCostBatch] = useState<StockBatch | null>(null);
  const [costValue, setCostValue] = useState("");
  const [savingCost, setSavingCost] = useState(false);

  // Live: a change made here (or a sync) shows at once. `version` is bumped after an adjustment.
  const data = useLiveQuery(async () => (db ? await loadProductStock(db, productId, reason === ALL ? undefined : reason, showCost) : undefined), [db, productId, reason, version, showCost]);

  const day = (iso: string) => format(new Date(iso), "PP");
  const dateTime = (iso: string) => format(new Date(iso), "PP p");

  const saveCost = async () => {
    if (!costBatch) return;
    const n = Number(costValue);
    if (!(n > 0)) return;
    setSavingCost(true);
    const res = await setBatchCost(costBatch.id, n);
    setSavingCost(false);
    if (res.error) {
      toast({ variant: "destructive", title: t("inventory.stock.adjustFailed"), description: res.error });
      return;
    }
    toast({ title: t("inventory.stock.saved") });
    setCostBatch(null);
  };

  if (data === undefined) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (data === null) return <p className="py-6 text-sm text-destructive">{t("inventory.local.err.product_not_found")}</p>;

  const summary: [string, string, boolean?][] = [
    [t("inventory.stock.current"), String(data.stock)],
    [t("inventory.stock.oversold"), String(data.owed), data.owed > 0],
    [t("inventory.stock.avgCost"), data.avg_cost != null ? formatCurrency(data.avg_cost) : "—"],
    [t("inventory.stock.valueAtCost"), formatCurrency(data.value_at_cost)],
    [t("inventory.stock.unknownQty"), String(data.unknown_qty), data.unknown_qty > 0],
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("inventory.stock.title")}</h3>
        <Button type="button" size="sm" onClick={onAdjust}>
          {t("inventory.form.adjust")}
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-sm sm:grid-cols-3">
        {summary.map(([label, value, warn]) => (
          <div key={label} className="space-y-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={cn("font-semibold", warn && "text-destructive")} dir="ltr">
              <span className="block text-start">{value}</span>
            </dd>
          </div>
        ))}
      </dl>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">{t("inventory.stock.batchesTitle")}</h4>
        {data.batches.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("inventory.stock.noBatches")}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">{t("inventory.stock.col.received")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.source")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.left")}</TableHead>
                  <TableHead className="text-start">{t("inventory.form.buyPrice")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.expiry")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.batches.map((b) => (
                  <TableRow key={b.id} className={cn(b.remaining_qty <= 0 && "text-muted-foreground")}>
                    <TableCell className="whitespace-nowrap">{day(b.received_at)}</TableCell>
                    <TableCell>{t(`inventory.stock.source.${b.source}` as any)}</TableCell>
                    <TableCell dir="ltr" className="text-start">
                      {b.remaining_qty} / {b.received_qty}
                    </TableCell>
                    <TableCell>
                      {b.unit_cost != null ? (
                        formatCurrency(b.unit_cost)
                      ) : (
                        // Batch ids exist on the server only: setting a batch's buy price needs internet.
                        <OnlineOnly inline>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              setCostBatch(b);
                              setCostValue("");
                            }}
                          >
                            {t("inventory.stock.setPrice")}
                          </Button>
                        </OnlineOnly>
                      )}
                    </TableCell>
                    <TableCell className={cn("whitespace-nowrap", expiryClass(b.remaining_qty > 0 ? b.expiry_date : null))}>
                      {b.expiry_date ? day(b.expiry_date) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">{t("inventory.stock.historyTitle")}</h4>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="h-8 w-44" aria-label={t("inventory.stock.filterReason")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("inventory.stock.allReasons")}</SelectItem>
              {MOVEMENT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {t(`inventory.stock.reason.${r}` as any)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {data.movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("inventory.stock.noMovements")}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">{t("inventory.stock.col.date")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.reason")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.change")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.beforeAfter")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.cost")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.col.by")}</TableHead>
                  <TableHead className="text-start">{t("inventory.stock.note")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.movements.map((m) => (
                  <TableRow key={m.id} className={cn(m.reversed_at && "text-muted-foreground")}>
                    <TableCell className="whitespace-nowrap">{dateTime(m.created_at)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <span>{t(movementLabelKey(m.reason, m.sub_reason) as any)}</span>
                        {m.reversed_at && <Badge variant="secondary">{t("inventory.stock.reversed")}</Badge>}
                        {"waiting" in m && !!m.waiting && <Badge variant="outline">{t("inventory.local.waiting")}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell
                      dir="ltr"
                      className={cn("text-start font-medium", m.qty_change > 0 ? "text-green-600 dark:text-green-400" : "text-destructive")}
                    >
                      {m.qty_change > 0 ? "+" : ""}
                      {m.qty_change}
                    </TableCell>
                    <TableCell dir="ltr" className="whitespace-nowrap text-start">
                      {m.qty_before} → {m.qty_after}
                    </TableCell>
                    <TableCell>{m.cost_total ? formatCurrency(m.cost_total) : "—"}</TableCell>
                    <TableCell>{m.staff_name ?? t("inventory.stock.owner")}</TableCell>
                    <TableCell className="max-w-[10rem] truncate" title={m.note ?? undefined}>
                      {m.note ?? ""}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <Dialog open={!!costBatch} onOpenChange={(o) => !o && setCostBatch(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("inventory.stock.setPriceTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="batch-cost">{t("inventory.form.buyPrice")}</Label>
            <Input id="batch-cost" type="number" min="0" step="0.01" value={costValue} onChange={(e) => setCostValue(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("inventory.stock.setPriceHint")}</p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCostBatch(null)}>
              {t("inventory.stock.cancel")}
            </Button>
            <Button type="button" disabled={savingCost || !(Number(costValue) > 0)} onClick={saveCost}>
              {savingCost && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("inventory.stock.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
