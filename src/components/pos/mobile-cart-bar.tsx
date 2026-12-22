"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronUp, CreditCard, Loader2, Package, ShoppingCart } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useCurrency } from "@/hooks/use-currency";
import type { useMultiCart } from "@/hooks/use-multi-cart";

/** How far (px) a finger must travel up on the mini-cart to open the cart. */
const SWIPE_UP = 30;

/**
 * The till's cart on a phone or portrait tablet (below `lg`): a frosted panel stuck to the bottom of the screen. Its top
 * shows the first products of the sale and their count; tapping it or swiping it up opens the cart (its tabs, lines and
 * price level) in a bottom sheet. Below, "Complete sale" with the total opens the payment. On a wide screen the cart
 * is a column instead.
 */
export function MobileCartBar({
  cart,
  cartCard,
  payDialog,
  onPay,
  busy,
  imageOf,
}: {
  cart: ReturnType<typeof useMultiCart>;
  /** The same cart card the wide layout shows in its column. */
  cartCard: ReactNode;
  /** The "Complete sale" dialog, without its own button (this panel's button opens it). */
  payDialog: ReactNode;
  /** Opens that dialog. */
  onPay: () => void;
  /** A sale is being saved. */
  busy: boolean;
  /** The picture of a product, for the thumbnails (cart lines carry none). */
  imageOf: (productId: string) => string | undefined;
}) {
  const { t } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  // "Complete sale" inside the sheet: open the payment only once the sheet has fully closed, so the two modals never
  // overlap (an overlap can leave the page unclickable).
  const payAfterClose = useRef(false);
  const touchY = useRef<number | null>(null);
  const items = cart.activeCart.items;
  const lines = items.length;
  const shown = items.slice(0, 3);

  return (
    <div className="sticky bottom-0 z-20 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4 lg:hidden">
      <div
        className="rounded-3xl border border-white/50 bg-background/70 p-2 shadow-[0_-8px_30px_-6px_rgb(0_0_0/0.18)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/10 dark:bg-background/60"
        onTouchStart={(e) => {
          touchY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchY.current;
          touchY.current = null;
          const end = e.changedTouches[0]?.clientY;
          if (start !== null && end !== undefined && end - start < -SWIPE_UP) setOpen(true);
        }}
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("pos.openCart")}
          className="block w-full rounded-2xl px-1.5 pb-2 pt-0.5 text-start outline-none transition-colors active:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden className="mx-auto mb-1.5 block h-1 w-9 rounded-full bg-muted-foreground/30" />
          <span className="flex items-center gap-3">
            {lines > 0 ? (
              <span className="flex shrink-0 items-center -space-x-2 rtl:space-x-reverse" aria-hidden>
                {shown.map((item, index) => {
                  const src = imageOf(item.productId);
                  return src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={index} src={src} alt="" className="h-9 w-9 rounded-xl bg-muted object-cover ring-2 ring-background" />
                  ) : (
                    <span key={index} className="grid h-9 w-9 place-items-center rounded-xl bg-muted text-muted-foreground ring-2 ring-background">
                      <Package className="h-4 w-4" />
                    </span>
                  );
                })}
                {lines > shown.length && (
                  <span className="grid h-9 min-w-9 place-items-center rounded-xl bg-primary px-1 text-xs font-bold text-primary-foreground ring-2 ring-background">
                    +{lines - shown.length}
                  </span>
                )}
              </span>
            ) : (
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground" aria-hidden>
                <ShoppingCart className="h-4 w-4" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">
                {lines > 0 ? `${t("pos.cartShort")} · ${t("pos.cartLines", { count: lines })}` : t("pos.cartEmpty")}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {lines > 0 ? t("pos.swipeUpForCart") : t("pos.scanToBegin")}
              </span>
            </span>
            <ChevronUp className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </span>
        </button>
        <Button
          type="button"
          size="lg"
          className="h-12 w-full justify-between gap-2 rounded-2xl pe-1.5 ps-4 shadow-md"
          disabled={lines === 0 || busy}
          onClick={onPay}
        >
          <span className="flex min-w-0 items-center gap-2">
            {busy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <CreditCard className="h-5 w-5 shrink-0" />}
            <span className="truncate">{busy ? t("pos.processing") : t("pos.completeSaleButton")}</span>
          </span>
          <AnimatedNumber
            className="shrink-0 rounded-xl bg-primary-foreground/20 px-3 py-1.5 font-bold tabular-nums"
            value={cart.activeCart.totalAmount}
            format={formatCurrency}
          />
        </Button>
      </div>
      {payDialog}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className="flex h-[85dvh] flex-col gap-3 overflow-hidden rounded-t-2xl p-3 pt-11"
          // Focus nothing on open: the first cart tab would pop its shortcut tooltip (and a phone has no keyboard to use).
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            if (!payAfterClose.current) return;
            payAfterClose.current = false;
            e.preventDefault();
            onPay();
          }}
        >
          <SheetTitle className="sr-only">{t("pos.currentSale")}</SheetTitle>
          <div className="min-h-0 flex-1">{cartCard}</div>
          <Button
            size="lg"
            className="w-full shrink-0"
            disabled={lines === 0 || busy}
            onClick={() => {
              payAfterClose.current = true;
              setOpen(false);
            }}
          >
            <CreditCard className="me-2 h-5 w-5" />
            {t("pos.completeSaleButton")}
          </Button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
