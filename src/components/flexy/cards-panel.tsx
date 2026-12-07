"use client";

import { ChevronLeft, Loader2, Minus, PackageX, Plus, ShoppingBag } from "lucide-react";
import { useRef, useState } from "react";

import { buyCards } from "@/app/flexy/actions";
import { OnlineAction } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyBalance, FlexyCard, FlexyCatalog, FlexyCategory, FlexyOrder } from "@/lib/blink/types/flexy";
import { newIdempotencyKey } from "@/lib/flexy";
import { cn } from "@/lib/utils";

import { ErrorNote, Ltr } from "./shared";

/** Cards / vouchers: category grid -> cards (value, your price, stock) -> quantity -> buy. */
export function CardsPanel({
  catalog,
  balance,
  onBought,
}: {
  catalog: FlexyCatalog;
  balance: FlexyBalance;
  onBought: (orders: FlexyOrder[], category: FlexyCategory, balance: FlexyBalance) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [category, setCategory] = useState<FlexyCategory | null>(null);
  const [card, setCard] = useState<FlexyCard | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code?: string; message?: string } | null>(null);
  const attempt = useRef(newIdempotencyKey());

  const total = card ? Math.round(card.price * quantity * 100) / 100 : 0;
  const enough = balance.available >= total;

  const buy = async () => {
    if (!card || !category || busy) return;
    setBusy(true);
    setError(null);
    const r = await buyCards({ voucher_id: card.id, quantity, idempotency_key: attempt.current });
    setBusy(false);
    if (!r.ok) {
      setError({ code: r.code, message: r.error });
      if (r.code) attempt.current = newIdempotencyKey();
      return;
    }
    attempt.current = newIdempotencyKey();
    onBought(r.data.orders, category, r.data.balance);
  };

  if (!category) {
    const cats = catalog.voucher_categories.filter((c) => c.cards.length > 0);
    if (cats.length === 0) return <p className="empty-text py-10 text-center text-muted-foreground">{t("flexy.cards.empty")}</p>;
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {cats.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c)}
            className="flex min-h-36 flex-col items-center justify-center gap-3 rounded-2xl border bg-card p-4 text-center font-bold shadow-sm transition hover:border-primary hover:shadow-md"
          >
            {c.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote category images from the Chargily catalog
              <img src={c.image} alt="" className="h-16 w-auto max-w-full object-contain" />
            ) : (
              <ShoppingBag className="h-12 w-12 text-primary" aria-hidden />
            )}
            {c.name}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Button
        variant="ghost"
        onClick={() => {
          setCategory(null);
          setCard(null);
          setQuantity(1);
          setError(null);
        }}
      >
        <ChevronLeft className="me-1 h-4 w-4 rtl:rotate-180" aria-hidden />
        {category.name}
      </Button>

      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {category.cards.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={c.out_of_stock}
              onClick={() => setCard(c)}
              aria-pressed={card?.id === c.id}
              className={cn(
                "flex min-h-28 flex-col justify-between gap-2 rounded-2xl border bg-card p-4 text-start transition",
                card?.id === c.id ? "border-primary ring-4 ring-primary/30" : "hover:border-primary/60",
                c.out_of_stock && "cursor-not-allowed opacity-50"
              )}
            >
              <span className="font-semibold">{c.name}</span>
              <span className="space-y-0.5">
                <Ltr className="block text-xl font-extrabold tabular-nums">{formatCurrency(c.face_value)}</Ltr>
                {c.out_of_stock ? (
                  <span className="flex items-center gap-1 text-sm font-semibold text-destructive">
                    <PackageX className="h-4 w-4" aria-hidden />
                    {t("flexy.error.out_of_stock")}
                  </span>
                ) : (
                  <span className="block text-sm text-muted-foreground">
                    {t("flexy.cards.yourPrice")} <Ltr className="font-semibold tabular-nums">{formatCurrency(c.price)}</Ltr>
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>

        <Card className="h-fit space-y-4 p-5 lg:sticky lg:top-4">
          {card ? (
            <>
              <p className="font-semibold">{card.name}</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{t("flexy.cards.quantity")}</span>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="-" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
                    <Minus className="h-5 w-5" aria-hidden />
                  </Button>
                  <span className="w-10 text-center text-2xl font-bold tabular-nums">{quantity}</span>
                  <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="+" onClick={() => setQuantity((q) => Math.min(10, q + 1))}>
                    <Plus className="h-5 w-5" aria-hidden />
                  </Button>
                </div>
              </div>
              <div className="flex justify-between border-t pt-3">
                <span className="text-muted-foreground">{t("flexy.summary.youPay")}</span>
                <Ltr className="text-xl font-extrabold tabular-nums">{formatCurrency(total)}</Ltr>
              </div>
              {!enough && <ErrorNote code="insufficient_balance" />}
              {error && <ErrorNote code={error.code} message={error.message} />}
              <OnlineAction messageKey="services.needs.cards">
                <Button className="h-16 w-full text-xl" disabled={busy || !enough || balance.frozen} onClick={() => void buy()}>
                  {busy ? <Loader2 className="me-2 h-5 w-5 animate-spin" aria-hidden /> : <ShoppingBag className="me-2 h-5 w-5" aria-hidden />}
                  {t("flexy.cards.buy")}
                </Button>
              </OnlineAction>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("flexy.cards.pick")}</p>
          )}
        </Card>
      </div>
    </div>
  );
}
