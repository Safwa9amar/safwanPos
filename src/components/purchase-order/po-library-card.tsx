"use client";

import { Library, Loader2 } from "lucide-react";
import { FadeImage as Image } from "@/components/ui/fade-image";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import type { LibraryHit } from "@/lib/blink/types/purchase-order";
import { NumInput } from "@/components/invoice-scan/num-input";

/** A Blink Library product with the two numbers needed to add it to the store: online price and cost. */
export function PoLibraryCard({
  hit,
  canAdd,
  busy,
  onAdd,
  onCancel,
}: {
  hit: LibraryHit;
  canAdd: boolean;
  busy: boolean;
  onAdd: (v: { onlinePrice: number; costPrice?: number }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [online, setOnline] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const valid = (online ?? 0) > 0;

  return (
    <div className="mt-2 space-y-3 rounded-xl border border-primary bg-card p-3">
      <div className="flex items-center gap-3">
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
          {hit.image ? <Image src={hit.image} alt="" fill sizes="40px" className="object-cover" unoptimized /> : <Library className="h-5 w-5 text-muted-foreground" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{hit.name}</p>
          <p className="font-mono text-xs text-muted-foreground" dir="ltr">{hit.barcode}</p>
          <p className="truncate text-xs text-muted-foreground">{[hit.brand, hit.category].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{t("po.new.source.library")}</span>
      </div>
      {canAdd ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{t("po.new.library.online_price")}</Label>
              <NumInput value={online} onChange={setOnline} flagged={!valid} aria-label={t("po.new.library.online_price")} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{t("po.new.library.cost")}</Label>
              <NumInput value={cost} onChange={setCost} aria-label={t("po.new.library.cost")} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={!valid || busy} onClick={() => onAdd({ onlinePrice: online ?? 0, costPrice: cost ?? undefined })}>
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("po.new.library.add_and_order")}
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>{t("po.new.cancel")}</Button>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t("po.new.library.ask_manager")}</p>
          <Button size="sm" variant="ghost" onClick={onCancel}>{t("po.new.cancel")}</Button>
        </div>
      )}
    </div>
  );
}
