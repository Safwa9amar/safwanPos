"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { FadeImage as Image } from "@/components/ui/fade-image";
import { Search } from "lucide-react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { useScannerWedge } from "@/hooks/use-scanner-wedge";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { smartMatches } from "@/lib/smart-find";
import { addOne, markRestAsZero, progress, setCounted, type CountProduct, type CountSession } from "@/lib/stock-count";
import { cn } from "@/lib/utils";

const PAGE = 100;

interface RowProps {
  p: CountProduct;
  expected: number;
  counted: number | undefined;
  blind: boolean;
  highlight: boolean;
  onChange: (id: string, qty: number | null) => void;
}

/** One product: the typed text is kept locally so "1." and "" survive while typing. */
const CountRow = memo(function CountRow({ p, expected, counted, blind, highlight, onChange }: RowProps) {
  const { t } = useTranslation();
  const weighed = isWeightedUnit(p.unit);
  const [draft, setDraft] = useState(counted === undefined ? "" : String(counted));
  useEffect(() => {
    setDraft((d) => ((d === "" ? undefined : Number(d)) === counted ? d : counted === undefined ? "" : String(counted)));
  }, [counted]);
  return (
    <li
      id={`count-row-${p.id}`}
      className={cn("flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors", counted !== undefined && "border-primary/40", highlight && "bg-primary/10 ring-2 ring-primary")}
    >
      {p.image ? (
        <Image src={p.image} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-md object-cover" />
      ) : (
        <div className="h-11 w-11 shrink-0 rounded-md bg-muted" aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{p.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          <span dir="ltr">{p.barcodes[0] ?? ""}</span>
          {!blind && (
            <>
              {p.barcodes[0] ? " · " : ""}
              {t("stockCount.expected")}: <span className="tabular-nums whitespace-nowrap">{expected}</span>
            </>
          )}
        </p>
      </div>
      <Input
        type="number"
        inputMode={weighed ? "decimal" : "numeric"}
        min="0"
        step={weighed ? "0.001" : "1"}
        value={draft}
        placeholder={t("stockCount.notCountedShort")}
        aria-label={`${t("stockCount.counted")}: ${p.name}`}
        className="w-24 shrink-0 text-center tabular-nums"
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (v === "") return onChange(p.id, null);
          const n = Number(v);
          if (Number.isFinite(n) && n >= 0) onChange(p.id, weighed ? n : Math.round(n));
        }}
      />
    </li>
  );
});

interface Props {
  session: CountSession;
  products: Map<string, CountProduct>;
  update: (f: (s: CountSession) => CountSession) => void;
  onReview: () => void;
  onCancel: () => void;
}

/** Counting: scan or type, search, progress. */
export function CountStep({ session, products, update, onReview, onCancel }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [flash, setFlash] = useState<string | null>(null);
  const [scrollTo, setScrollTo] = useState<{ id: string; n: number } | null>(null);
  const [confirmZero, setConfirmZero] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const scans = useRef(0);

  const list = useMemo(
    () =>
      session.items
        .map((i) => ({ item: i, p: products.get(i.id) }))
        .filter((x): x is { item: { id: string; expected: number }; p: CountProduct } => !!x.p)
        .filter((x) => smartMatches(search, { name: x.p.name, barcodes: x.p.barcodes, also: [x.p.category] })),
    [session.items, products, search],
  );
  const shown = list.slice(0, limit);
  const { counted, total } = progress(session);

  const onChange = useMemo(() => (id: string, qty: number | null) => update((s) => setCounted(s, id, qty)), [update]);

  useScannerWedge((code) => {
    const hit = session.items.find((i) => products.get(i.id)?.barcodes.includes(code));
    if (!hit) {
      toast({ variant: "destructive", title: t("stockCount.scanUnknown", { code }) });
      return;
    }
    update((s) => addOne(s, hit.id));
    setSearch("");
    const idx = session.items.findIndex((i) => i.id === hit.id);
    setLimit((l) => Math.max(l, idx + 1));
    setScrollTo({ id: hit.id, n: ++scans.current });
  });

  useEffect(() => {
    if (!scrollTo) return;
    setFlash(scrollTo.id);
    const raf = requestAnimationFrame(() => document.getElementById(`count-row-${scrollTo.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    const timer = setTimeout(() => setFlash(null), 1500);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [scrollTo]);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium">{t("stockCount.progress", { counted, total })}</span>
          <span className="tabular-nums text-muted-foreground">{total ? Math.round((counted / total) * 100) : 0}%</span>
        </div>
        <Progress value={total ? (counted / total) * 100 : 0} />
        <p className="text-xs text-muted-foreground">{t("stockCount.scanHint")}</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="ps-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("stockCount.search")} aria-label={t("stockCount.search")} />
        </div>
        <Button variant="outline" onClick={() => setConfirmZero(true)} disabled={counted === total}>
          {t("stockCount.markRestZero")}
        </Button>
      </div>

      {list.length === 0 ? (
        <p className="empty-text py-8 text-center text-sm text-muted-foreground">{t("stockCount.noMatch")}</p>
      ) : (
        <ul className="space-y-2">
          {shown.map(({ item, p }) => (
            <CountRow key={p.id} p={p} expected={item.expected} counted={session.counted[p.id]} blind={session.blind} highlight={flash === p.id} onChange={onChange} />
          ))}
        </ul>
      )}
      {list.length > shown.length && (
        <Button variant="outline" className="w-full" onClick={() => setLimit((l) => l + PAGE)}>
          {t("stockCount.showMore", { count: list.length - shown.length })}
        </Button>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t bg-background/95 p-3 backdrop-blur sm:mx-0 sm:flex-row sm:justify-end sm:rounded-lg sm:border">
        <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
          {t("stockCount.discard")}
        </Button>
        <Button onClick={onReview} disabled={counted === 0}>
          {t("stockCount.toReview")}
        </Button>
      </div>

      <AlertDialog open={confirmZero} onOpenChange={setConfirmZero}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("stockCount.zeroTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("stockCount.zeroBody", { count: total - counted })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("stockCount.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => update(markRestAsZero)}>{t("stockCount.zeroConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("stockCount.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("stockCount.discardBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("stockCount.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={onCancel}>{t("stockCount.discard")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
