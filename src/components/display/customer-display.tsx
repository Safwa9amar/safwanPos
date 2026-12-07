"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";

import { useAuth } from "@/context/auth-context";
import { useCurrency } from "@/hooks/use-currency";
import { useCustomerDisplay } from "@/hooks/use-customer-display";
import { useTranslation } from "@/hooks/use-translation";
import type { DisplayLine } from "@/lib/customer-display";
import { formatNumber } from "@/lib/money";
import { cn } from "@/lib/utils";

/** The shop's mark: the logo when there is one, else its initial. */
function Mark({ logo, name, className }: { logo: string | null; name: string; className?: string }) {
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo} alt="" className={cn("rounded-3xl object-contain", className)} />;
  }
  return (
    <div aria-hidden className={cn("flex items-center justify-center rounded-3xl bg-primary/10 font-bold text-primary", className)}>
      <span className="text-[0.5em]">{(name.trim()[0] ?? "B").toUpperCase()}</span>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-6", strong ? "text-foreground" : "text-muted-foreground")}>
      <span className={strong ? "text-[clamp(1.5rem,3.2vw,3.5rem)] font-semibold" : "text-[clamp(1.25rem,2.4vw,2.5rem)]"}>{label}</span>
      <span className={cn("tabular-nums whitespace-nowrap", strong ? "text-[clamp(2.25rem,6vw,7rem)] font-extrabold leading-none" : "text-[clamp(1.25rem,2.6vw,2.75rem)] font-semibold")}>{value}</span>
    </div>
  );
}

/**
 * /display: what the customer sees. Welcome -> the basket as it is built -> the amounts and a thank-you.
 * Large type (readable from 2 m), in the app's language and direction (the root layout sets `dir`), light and dark.
 * Shows no cost, no stock and no customer name: the till only sends names, quantities and prices.
 */
export function CustomerDisplay() {
  const { t, language } = useTranslation();
  const tr = t as unknown as (key: string, o?: Record<string, unknown>) => string;
  const { user } = useAuth();
  const { formatCurrency } = useCurrency();
  const fallback = useMemo(() => ({ storeName: user?.store?.name ?? "", logo: user?.store?.logo ?? null }), [user?.store?.name, user?.store?.logo]);
  const { view } = useCustomerDisplay(user?.storeId ?? "", fallback);

  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const goFull = () => {
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const qty = (l: DisplayLine) => {
    const n = formatNumber(l.quantity, language, { maximumFractionDigits: 3 });
    return l.unit && l.unit !== "EACH" ? `${n} ${tr(`units.${l.unit}`)}` : n;
  };

  // Keep the newest line in sight while the list grows.
  const focusRef = useRef<HTMLLIElement | null>(null);
  const focus = view.focus ?? -1;
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus, view.cart]);

  let body: React.ReactNode;

  if (view.kind === "cart" && view.cart) {
    const cart = view.cart;
    const last = focus >= 0 ? cart.lines[focus] : undefined;
    body = (
      <>
        {last && (
          <div className="mx-[4vw] mt-[2vh] rounded-3xl border bg-card p-[2.2vw] shadow-sm">
            <p className="text-[clamp(1rem,1.8vw,2rem)] font-medium text-muted-foreground">{tr("display.lastAdded")}</p>
            <p className="mt-1 break-words text-[clamp(1.75rem,4.2vw,5rem)] font-bold leading-tight">{last.name}</p>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <span className="tabular-nums whitespace-nowrap text-[clamp(1.25rem,2.8vw,3.25rem)] text-muted-foreground">
                {qty(last)} × {formatCurrency(last.unitPrice)}
                {last.listPrice ? <s className="ms-3 opacity-60">{formatCurrency(last.listPrice)}</s> : null}
              </span>
              <span className="tabular-nums whitespace-nowrap text-[clamp(1.75rem,4.2vw,5rem)] font-extrabold text-primary">{formatCurrency(last.lineTotal)}</span>
            </div>
          </div>
        )}
        <ul className="mx-[4vw] mt-[2vh] min-h-0 flex-1 divide-y overflow-y-auto">
          {cart.lines.map((l, i) => (
            <li key={i} ref={i === focus ? focusRef : undefined} className={cn("grid grid-cols-1 gap-x-6 gap-y-1 py-[1.2vh] sm:grid-cols-[1fr_auto]", i === focus && "font-semibold")}>
              <span className="break-words text-[clamp(1.1rem,2.3vw,2.75rem)]">{l.name}</span>
              <span className="flex items-baseline justify-between gap-6 sm:justify-end">
                <span className="tabular-nums whitespace-nowrap text-[clamp(1rem,1.9vw,2.25rem)] text-muted-foreground">
                  {qty(l)} × {formatCurrency(l.unitPrice)}
                  {l.listPrice ? <s className="ms-2 opacity-60">{formatCurrency(l.listPrice)}</s> : null}
                </span>
                <span className="min-w-[8ch] text-end tabular-nums whitespace-nowrap text-[clamp(1.1rem,2.3vw,2.75rem)] font-semibold">{formatCurrency(l.lineTotal)}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="space-y-2 border-t-2 bg-card px-[4vw] py-[2vh]">
          {cart.discount > 0 && (
            <>
              <Row label={tr("display.subtotal")} value={formatCurrency(cart.subtotal)} />
              <Row label={tr("display.discount")} value={`- ${formatCurrency(cart.discount)}`} />
            </>
          )}
          <Row strong label={tr("display.total")} value={formatCurrency(cart.total)} />
        </div>
      </>
    );
  } else if (view.kind === "paid" && view.paid) {
    const p = view.paid;
    const paidLabel = p.paymentType === "CARD" ? "display.paidCard" : p.paymentType === "CREDIT" ? "display.paidCredit" : "display.paidCash";
    body = (
      <div className="flex flex-1 flex-col items-stretch justify-center gap-[3vh] px-[6vw]">
        <Row strong label={tr("display.total")} value={formatCurrency(p.total)} />
        <Row label={tr(paidLabel)} value={formatCurrency(p.paid)} />
        {p.change > 0 && (
          <div className="rounded-3xl bg-primary/10 p-[2.5vw]">
            <Row strong label={tr("display.change")} value={formatCurrency(p.change)} />
          </div>
        )}
        <div className="pt-[2vh] text-center">
          <p className="text-[clamp(2.5rem,7vw,8rem)] font-extrabold leading-tight text-primary">{tr("display.thankYou")}</p>
          <p className="mt-2 text-[clamp(1.25rem,2.6vw,3rem)] text-muted-foreground">{tr("display.thankYouSub")}</p>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-[3vh] px-[6vw] text-center">
        <Mark logo={view.logo} name={view.storeName} className="h-[22vmin] w-[22vmin] text-[22vmin]" />
        {view.storeName && <p className="break-words text-[clamp(2rem,6vw,7rem)] font-extrabold leading-tight">{view.storeName}</p>}
        <p className="text-[clamp(1.5rem,3.6vw,4.25rem)] text-muted-foreground">{tr("display.welcome")}</p>
      </div>
    );
  }

  return (
    <main className="relative flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
      {view.kind !== "idle" && (
        <header className="flex items-center gap-4 px-[4vw] pt-[2vh]">
          <Mark logo={view.logo} name={view.storeName} className="h-[6vmin] w-[6vmin] text-[6vmin]" />
          <span className="truncate text-[clamp(1.1rem,2.2vw,2.5rem)] font-semibold">{view.storeName}</span>
        </header>
      )}
      {body}
      {!full && (
        <button
          type="button"
          onClick={goFull}
          className="absolute end-3 top-3 z-10 flex items-center gap-2 rounded-full border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground opacity-40 transition-opacity hover:opacity-100 focus-visible:opacity-100"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          {tr("display.fullscreen")}
        </button>
      )}
    </main>
  );
}
