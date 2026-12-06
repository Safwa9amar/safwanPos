"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { addLibraryProduct } from "@/app/product-discovery/actions";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { runWithConcurrency } from "@/lib/blink/bulk";
import {
  applyToAll,
  localizedLibraryField,
  parseBulkDraft,
  type ApiLibraryProduct,
  type BulkAddDraft,
} from "@/lib/blink/types/library";
import type { Category } from "@/types";

const LIB = "__library__";
type ItemState = { status: "idle" | "saving" | "done" | "error"; error?: string };

const emptyDraft = (p: ApiLibraryProduct, categories: Category[]): BulkAddDraft => {
  const match = categories.find((c) => c.name.toLowerCase() === (p.category ?? "").toLowerCase());
  return { onlinePrice: "", posPrice: "", stock: "", category: match?.name ?? "" };
};

interface Props {
  items: ApiLibraryProduct[];
  categories: Category[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with every library id that was added (also on partial success). */
  onAdded: (ids: string[]) => void;
  onRemove: (id: string) => void;
}

export function BulkAddSheet({ items, categories, open, onOpenChange, onAdded, onRemove }: Props) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const online = useCanActOnline();
  const [drafts, setDrafts] = useState<Record<string, BulkAddDraft>>({});
  const [states, setStates] = useState<Record<string, ItemState>>({});
  const [running, setRunning] = useState(false);
  /** Items added by earlier runs of this sheet (they leave the selection). */
  const [addedBefore, setAddedBefore] = useState(0);
  const [bulk, setBulk] = useState<BulkAddDraft>({ onlinePrice: "", posPrice: "", stock: "", category: "" });

  // Keep a draft per selected item; drop drafts of removed ones.
  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, BulkAddDraft> = {};
      for (const p of items) next[p.id] = prev[p.id] ?? emptyDraft(p, categories);
      return next;
    });
  }, [items, categories]);

  useEffect(() => {
    if (!open && !running) {
      setStates({});
      setAddedBefore(0);
    }
  }, [open, running]);

  const patch = (id: string, change: Partial<BulkAddDraft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...change } }));

  const pending = useMemo(() => items.filter((p) => states[p.id]?.status !== "done"), [items, states]);
  const doneCount = items.length - pending.length + addedBefore;
  const total = items.length + addedBefore;
  const failed = items.filter((p) => states[p.id]?.status === "error").length;
  const progress = items.length ? Math.round(((doneCount + failed) / total) * 100) : 0;

  const invalid = (p: ApiLibraryProduct) => {
    const d = drafts[p.id];
    return !d || !parseBulkDraft(d).ok;
  };

  const run = async () => {
    const todo = pending.filter((p) => states[p.id]?.status !== "saving");
    if (todo.some(invalid)) {
      toast({ variant: "destructive", title: t("inventory.discovery.errorTitle"), description: t("inventory.discovery.priceRequired") });
      return;
    }
    setRunning(true);
    setStates((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v.status === "done")));
    const added: string[] = [];
    await runWithConcurrency(todo, 3, async (p) => {
      const parsed = parseBulkDraft(drafts[p.id]);
      if (!parsed.ok) return;
      setStates((s) => ({ ...s, [p.id]: { status: "saving" } }));
      const res = await addLibraryProduct({
        libraryId: p.id,
        onlinePrice: parsed.onlinePrice,
        posPrice: parsed.posPrice,
        stock: parsed.stock,
        // A library category the store does not have yet is created with the product.
        category: parsed.category ?? p.category ?? undefined,
      });
      if (res.success || res.code === "already_in_store") {
        added.push(p.id);
        setStates((s) => ({ ...s, [p.id]: { status: "done" } }));
      } else {
        setStates((s) => ({ ...s, [p.id]: { status: "error", error: res.error ?? t("inventory.discovery.addFailed") } }));
      }
    });
    setRunning(false);
    if (added.length) {
      setAddedBefore((n) => n + added.length);
      onAdded(added);
    }
    const errors = todo.length - added.length;
    toast(
      errors === 0
        ? { title: t("inventory.discovery.bulk.allAdded", { count: added.length }) }
        : { variant: "destructive", title: t("inventory.discovery.bulk.someFailed", { added: added.length, failed: errors }) }
    );
    if (errors === 0) onOpenChange(false);
  };

  const name = (p: ApiLibraryProduct) => localizedLibraryField(p, "name", language);

  return (
    <Sheet open={open} onOpenChange={(o) => !running && onOpenChange(o)}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="p-4 pb-3 sm:p-6 sm:pb-3">
          <SheetTitle>{t("inventory.discovery.bulk.title", { count: items.length })}</SheetTitle>
          <SheetDescription>{t("inventory.discovery.addDescription")}</SheetDescription>
        </SheetHeader>

        {items.length > 1 && (
          <div className="space-y-2 border-y bg-muted/40 px-4 py-3 sm:px-6">
            <p className="text-xs font-semibold">{t("inventory.discovery.bulk.applyToAll")}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input
                type="number" step="0.01" min="0" inputMode="decimal"
                aria-label={t("inventory.onlinePrice")} placeholder={t("inventory.onlinePrice")}
                value={bulk.onlinePrice} disabled={running}
                onChange={(e) => { setBulk((b) => ({ ...b, onlinePrice: e.target.value })); setDrafts((d) => applyToAll(d, { onlinePrice: e.target.value })); }}
              />
              <Input
                type="number" step="0.01" min="0" inputMode="decimal"
                aria-label={t("inventory.price")} placeholder={t("inventory.discovery.bulk.tillOptional")}
                value={bulk.posPrice} disabled={running}
                onChange={(e) => { setBulk((b) => ({ ...b, posPrice: e.target.value })); setDrafts((d) => applyToAll(d, { posPrice: e.target.value })); }}
              />
              <Input
                type="number" step="0.001" min="0" inputMode="decimal"
                aria-label={t("inventory.stock")} placeholder={t("inventory.stock")}
                value={bulk.stock} disabled={running}
                onChange={(e) => { setBulk((b) => ({ ...b, stock: e.target.value })); setDrafts((d) => applyToAll(d, { stock: e.target.value })); }}
              />
            </div>
          </div>
        )}

        <ScrollArea className="min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block">
          <ul className="space-y-3 p-4 sm:p-6">
            {items.map((p) => {
              const d = drafts[p.id];
              const st = states[p.id] ?? { status: "idle" };
              if (!d) return null;
              return (
                <li key={p.id} className="space-y-3 rounded-lg border p-3">
                  <div className="flex items-center gap-3">
                    {p.photos[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.photos[0]} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-md bg-muted object-cover" />
                    ) : (
                      <div className="h-12 w-12 shrink-0 rounded-md bg-muted" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{name(p)}</p>
                      <p className="truncate text-xs text-muted-foreground">{[p.brand, p.barcode].filter(Boolean).join(" · ")}</p>
                    </div>
                    {st.status === "saving" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("inventory.discovery.bulk.saving")} />}
                    {st.status === "done" && <CheckCircle2 className="h-5 w-5 text-success" aria-label={t("inventory.discovery.added")} />}
                    {st.status === "error" && <AlertCircle className="h-5 w-5 text-destructive" />}
                    {st.status !== "done" && st.status !== "saving" && !running && (
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => onRemove(p.id)} aria-label={t("inventory.discovery.bulk.remove")}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  {st.status === "error" && <p className="text-xs text-destructive">{st.error}</p>}

                  {st.status !== "done" && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor={`b-online-${p.id}`} className="text-xs">{t("inventory.onlinePrice")}</Label>
                        <Input id={`b-online-${p.id}`} type="number" step="0.01" min="0" inputMode="decimal" value={d.onlinePrice} disabled={running}
                          aria-invalid={d.onlinePrice !== "" && invalid(p)}
                          onChange={(e) => patch(p.id, { onlinePrice: e.target.value })} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`b-pos-${p.id}`} className="text-xs">{t("inventory.price")}</Label>
                        <Input id={`b-pos-${p.id}`} type="number" step="0.01" min="0" inputMode="decimal" value={d.posPrice} disabled={running}
                          placeholder={d.onlinePrice} onChange={(e) => patch(p.id, { posPrice: e.target.value })} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`b-stock-${p.id}`} className="text-xs">{t("inventory.stock")}</Label>
                        <Input id={`b-stock-${p.id}`} type="number" step="0.001" min="0" inputMode="decimal" value={d.stock} disabled={running}
                          onChange={(e) => patch(p.id, { stock: e.target.value })} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("inventory.category")}</Label>
                        <Select value={d.category || LIB} onValueChange={(v) => patch(p.id, { category: v === LIB ? "" : v })} disabled={running}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={LIB}>{p.category || t("inventory.noCategory")}</SelectItem>
                            {categories.map((c) => (
                              <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </ScrollArea>

        <SheetFooter className="flex-col gap-3 border-t p-4 sm:p-6 sm:flex-col sm:space-x-0 rtl:space-x-reverse">
          {(running || doneCount + failed > 0) && (
            <div className="space-y-1">
              <Progress value={progress} aria-label={t("inventory.discovery.bulk.progress")} />
              <p className="text-xs text-muted-foreground">
                {t("inventory.discovery.bulk.progressText", { done: doneCount, total, failed })}
              </p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t("inventory.onlinePriceHelp")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={running}>{t("inventory.discovery.cancel")}</Button>
            <Button onClick={run} disabled={running || pending.length === 0 || !online}>
              {running && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {failed > 0 && !running ? t("inventory.discovery.bulk.retryFailed") : t("inventory.discovery.bulk.addAll", { count: pending.length })}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
