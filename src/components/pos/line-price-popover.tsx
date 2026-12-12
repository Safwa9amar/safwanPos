"use client";

import { trackFeature } from "@/lib/usage";
import { useMemo, useState } from "react";
import { Tag } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { lineTotal } from "@/lib/cart-math";
import { resolveLinePrice, type LinePriceMode, type LinePriceResult, type TillActor } from "@/lib/line-price";
import type { TillSettings } from "@/lib/till-settings";
import type { CartItem } from "@/types";

type Applied = Extract<LinePriceResult, { ok: true }>;

interface Props {
  item: CartItem;
  role: TillActor;
  settings: TillSettings;
  onApply: (result: Applied) => void;
}

/** The small "price" button of a cart line: a discount (percent or amount) or a typed new unit price, with the result shown live. */
export function LinePricePopover({ item, role, settings, onApply }: Props) {
  const { t } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"discount" | "price">("discount");
  const [unit, setUnit] = useState<"percent" | "amount">("percent");
  const [text, setText] = useState("");

  const list = item.listPrice ?? item.price;
  const mode: LinePriceMode = tab === "price" ? "price" : unit;
  const typed = text.trim() === "" ? null : Number(text.replace(",", "."));
  const result = useMemo(
    () => (typed === null ? null : resolveLinePrice({ role, settings, list, mode, value: typed })),
    [typed, role, settings, list, mode]
  );

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setText("");
  };
  const apply = () => {
    if (!result || !result.ok) return;
    if (result.manual) trackFeature(result.manual === "override" ? "line.price_change" : "line.discount");
    onApply(result);
    close(false);
  };
  const reset = () => {
    onApply({ ok: true, price: list, manual: null });
    close(false);
  };

  const error = result && !result.ok
    ? result.reason === "too_low" ? t("pos.linePrice.tooLow", { price: formatCurrency(result.limit ?? 0) })
    : result.reason === "too_high" ? t("pos.linePrice.tooHigh", { price: formatCurrency(result.limit ?? 0) })
    : t("pos.linePrice.invalid")
    : null;

  const seg = (active: boolean) => cn("h-8 flex-1 px-2 text-xs", active ? "bg-secondary font-semibold" : "text-muted-foreground");

  return (
    <Popover open={open} onOpenChange={close}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-6 w-6 shrink-0 text-muted-foreground", item.manual && "text-primary")}
          aria-label={t("pos.linePrice.action")}
          title={t("pos.linePrice.action")}
        >
          <Tag className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(18rem,calc(100vw-2rem))] space-y-3 p-3">
        <p className="text-sm font-semibold">{t("pos.linePrice.title")}</p>
        <div className="flex gap-1 rounded-md border p-0.5" role="tablist">
          <Button type="button" variant="ghost" role="tab" aria-selected={tab === "discount"} className={seg(tab === "discount")} onClick={() => { setTab("discount"); setText(""); }}>{t("pos.linePrice.discount")}</Button>
          <Button type="button" variant="ghost" role="tab" aria-selected={tab === "price"} className={seg(tab === "price")} onClick={() => { setTab("price"); setText(""); }}>{t("pos.linePrice.newPrice")}</Button>
        </div>
        {tab === "discount" && (
          <div className="flex gap-1 rounded-md border p-0.5">
            <Button type="button" variant="ghost" aria-pressed={unit === "percent"} className={seg(unit === "percent")} onClick={() => setUnit("percent")}>{t("pos.linePrice.percentOff")}</Button>
            <Button type="button" variant="ghost" aria-pressed={unit === "amount"} className={seg(unit === "amount")} onClick={() => setUnit("amount")}>{t("pos.linePrice.amountOff")}</Button>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`line-price-${item.productId}`} className="text-xs text-muted-foreground">
            {tab === "price" ? t("pos.linePrice.newUnitPrice") : unit === "percent" ? t("pos.linePrice.percentOff") : t("pos.linePrice.amountOff")}
          </Label>
          <Input
            id={`line-price-${item.productId}`}
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            autoFocus
            className="h-9"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
          />
          {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
        </div>
        <dl className="space-y-1 text-sm tabular-nums">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-muted-foreground">{t("pos.linePrice.listPrice")}</dt>
            <dd className="whitespace-nowrap">{formatCurrency(list)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-muted-foreground">{t("pos.linePrice.newUnitPrice")}</dt>
            <dd className="whitespace-nowrap font-medium">{result?.ok ? formatCurrency(result.price) : "—"}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-muted-foreground">{t("pos.linePrice.newLineTotal")}</dt>
            <dd className="whitespace-nowrap font-semibold">{result?.ok ? formatCurrency(lineTotal(result.price, item.quantity)) : "—"}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2">
          <Button type="button" size="sm" disabled={!result?.ok} onClick={apply}>{t("pos.linePrice.apply")}</Button>
          {item.manual && <Button type="button" size="sm" variant="outline" onClick={reset}>{t("pos.linePrice.backToList")}</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
