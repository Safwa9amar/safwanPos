"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Loader2 } from "lucide-react";

import { CountStep } from "@/components/inventory/count/count-step";
import { ReviewStep, type Failure } from "@/components/inventory/count/review-step";
import { SummaryStep } from "@/components/inventory/count/summary-step";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { useTranslation } from "@/hooks/use-translation";
import type { ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { canAdjustStock } from "@/lib/offline/catalog-payloads";
import type { PosLocalDb } from "@/lib/offline/db";
import {
  adjustmentFor, buildScope, diffRows, entryState, markApplied, startSession,
  type CountPhase, type CountScope, type CountSession, type CountProduct,
} from "@/lib/stock-count";
import { useActor } from "@/hooks/use-permission";

/** Where the count in progress is kept on this PC (the generic `meta` table: no schema change). */
const META_KEY = "stockCount";

const toCountProduct = (p: ProductWithCategoryAndBarcodes): CountProduct => ({
  id: p.id,
  name: p.name,
  barcodes: p.barcodes.map((b) => b.code),
  stock: p.stock,
  minStock: p.minStock,
  price: p.price,
  unit: p.unit,
  image: p.image,
  category: p.category?.name ?? "",
});

interface Props {
  products: ProductWithCategoryAndBarcodes[];
  categories: string[];
}

export function StockCountClient({ products: raw, categories }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();
  const { db } = useSync() as { db: PosLocalDb | null };
  const ops = useCatalogOps();
  const storeId = user?.storeId ?? "";
  const role = useActor();
  const allowed = canAdjustStock(role);

  const products = useMemo(() => raw.map(toCountProduct), [raw]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const [session, setSession] = useState<CountSession | null>(null);
  const [saved, setSaved] = useState<CountSession | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [applying, setApplying] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<Failure[]>([]);
  const sessionRef = useRef<CountSession | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // Load the saved count once the database is open.
  useEffect(() => {
    if (!db || loaded) return;
    let off = false;
    db.meta.get(META_KEY).then((row) => {
      if (off) return;
      const e = entryState(row?.value, storeId);
      setSaved(e.kind === "resume" ? e.session : null);
      setLoaded(true);
    });
    return () => {
      off = true;
    };
  }, [db, loaded, storeId]);

  // Save as it goes (debounced) so a refresh or a power cut loses at most the last moments.
  useEffect(() => {
    if (!db || !session) return;
    const timer = setTimeout(() => void db.meta.put({ key: META_KEY, value: session }), 300);
    return () => clearTimeout(timer);
  }, [db, session]);

  const update = useCallback((f: (s: CountSession) => CountSession) => setSession((s) => (s ? f(s) : s)), []);
  const setPhase = (phase: CountPhase) => update((s) => ({ ...s, phase }));

  const clear = async () => {
    setSession(null);
    setSaved(null);
    setFailures([]);
    if (db) await db.meta.delete(META_KEY);
  };

  const rows = useMemo(() => (session ? diffRows(session, products) : []), [session, products]);

  const apply = async () => {
    const s0 = sessionRef.current;
    if (!s0 || !db || !ops) return;
    const todo = diffRows(s0, products);
    const fails: Failure[] = [];
    setFailures([]);
    setApplying({ done: 0, total: todo.length });
    for (let i = 0; i < todo.length; i++) {
      const r = todo[i];
      const s = sessionRef.current!;
      // The stock is read again right before sending: a sale may have happened since the review.
      const live = (await db.products.get(r.id))?.stock;
      const adj = live === undefined ? null : adjustmentFor(s.counted[r.id], live, r.reason, s.note);
      if (live !== undefined && !adj) {
        update((x) => markApplied(x, r.id, { diff: 0, value: 0, reason: r.reason }));
      } else if (adj) {
        const res = await ops.adjustStock(r.id, adj.body);
        if ("error" in res || !res.data) {
          const code = "error" in res ? res.error : "";
          fails.push({ id: r.id, name: r.name, error: code === "offline_blocked" ? t("offline.blocked.error") : code ? t(`inventory.local.err.${code}` as never) : t("stockCount.failedUnknown") });
        } else {
          const price = byId.get(r.id)?.price ?? 0;
          const line = { diff: adj.diff, value: Math.round(adj.diff * price * 100) / 100, reason: r.reason };
          update((x) => markApplied(x, r.id, line));
        }
      } else {
        fails.push({ id: r.id, name: r.name, error: t("inventory.local.err.product_not_found" as never) });
      }
      setApplying({ done: i + 1, total: todo.length });
    }
    setApplying(null);
    setFailures(fails);
    if (fails.length === 0) setPhase("summary");
  };

  if (!allowed) {
    return (
      <div className="p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("stockCount.title")}</CardTitle>
            <CardDescription>{t("stockCount.forbidden")}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <Card className="mx-auto max-w-3xl shadow-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5" />
            {t("stockCount.title")}
          </CardTitle>
          <CardDescription>{session ? t(`stockCount.phase.${session.phase}` as never) : t("stockCount.subtitle")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!loaded ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
            </div>
          ) : !session ? (
            <StartStep
              products={products}
              categories={categories}
              saved={saved}
              defaultBlind={!canAdjustStock(role)}
              onResume={() => {
                setSession(saved);
                setSaved(null);
              }}
              onDiscard={clear}
              onStart={(scope, blind) => setSession(startSession({ products, scope, blind, storeId, now: new Date() }))}
              onBack={() => router.push("/inventory")}
            />
          ) : session.phase === "count" ? (
            <CountStep session={session} products={byId} update={update} onReview={() => setPhase("review")} onCancel={clear} />
          ) : session.phase === "review" ? (
            <ReviewStep
              session={session}
              rows={rows}
              update={update}
              applying={applying}
              failures={failures}
              onBack={() => setPhase("count")}
              onApply={apply}
              onSummary={() => setPhase("summary")}
              onDone={async () => {
                await clear();
                router.push("/inventory");
              }}
            />
          ) : (
            <SummaryStep
              session={session}
              products={byId}
              failures={failures}
              onDone={async () => {
                await clear();
                router.push("/inventory");
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

interface StartProps {
  products: CountProduct[];
  categories: string[];
  saved: CountSession | null;
  defaultBlind: boolean;
  onResume: () => void;
  onDiscard: () => void;
  onStart: (scope: CountScope, blind: boolean) => void;
  onBack: () => void;
}

function StartStep({ products, categories, saved, defaultBlind, onResume, onDiscard, onStart, onBack }: StartProps) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<CountScope["kind"]>("all");
  const [category, setCategory] = useState("");
  const [blind, setBlind] = useState(defaultBlind);
  const scope: CountScope = kind === "category" ? { kind, category } : { kind };
  const n = (s: CountScope) => buildScope(products, s).length;
  const inScope = n(scope);
  const savedProgress = saved ? saved.items.filter((i) => saved.counted[i.id] !== undefined).length : 0;

  return (
    <div className="space-y-6">
      {saved && (
        <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
          <p className="font-medium">{t("stockCount.savedTitle")}</p>
          <p className="text-sm text-muted-foreground">
            {t("stockCount.savedBody", { counted: savedProgress, total: saved.items.length, date: new Date(saved.startedAt).toLocaleString() })}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={onResume}>{t("stockCount.resume")}</Button>
            <Button variant="outline" onClick={onDiscard}>
              {t("stockCount.discard")}
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <Label className="text-base">{t("stockCount.whatToCount")}</Label>
        <RadioGroup value={kind} onValueChange={(v) => setKind(v as CountScope["kind"])} className="space-y-2">
          {(
            [
              ["all", t("stockCount.scopeAll"), n({ kind: "all" })],
              ["category", t("stockCount.scopeCategory"), category ? n({ kind: "category", category }) : null],
              ["low", t("stockCount.scopeLow"), n({ kind: "low" })],
            ] as const
          ).map(([k, label, count]) => (
            <Label key={k} htmlFor={`scope-${k}`} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal">
              <RadioGroupItem id={`scope-${k}`} value={k} />
              <span className="flex-1">{label}</span>
              {count !== null && <span className="text-sm tabular-nums text-muted-foreground">{count}</span>}
            </Label>
          ))}
        </RadioGroup>
        {kind === "category" && (
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label={t("stockCount.scopeCategory")}>
              <SelectValue placeholder={t("stockCount.pickCategory")} />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <div>
          <Label htmlFor="count-blind">{t("stockCount.blind")}</Label>
          <p className="text-xs text-muted-foreground">{t("stockCount.blindHint")}</p>
        </div>
        <Switch id="count-blind" checked={blind} onCheckedChange={setBlind} />
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onBack}>
          {t("stockCount.cancel")}
        </Button>
        <Button disabled={inScope === 0 || (kind === "category" && !category)} onClick={() => onStart(scope, blind)}>
          {t("stockCount.start", { count: inScope })}
        </Button>
      </div>
    </div>
  );
}
