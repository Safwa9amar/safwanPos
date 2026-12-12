"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Banknote, ChevronRight, CreditCard, ShoppingBag, Smartphone, Wrench } from "lucide-react";

import { Ltr } from "@/components/flexy/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { balanceBefore, entryCategory, entryExplanationKey, shortRef, type EntryCategory } from "@/lib/blink/types/cash-wallet";
import type { WalletEntry } from "@/lib/blink/types/flexy";
import { entryLabel } from "@/lib/flexy-wallet";
import { cn } from "@/lib/utils";

import { InfoRow, useDateFormat } from "./shared";

const MASK = "••••••";

const ICON: Record<EntryCategory, typeof ArrowUpRight> = {
  order: ShoppingBag,
  flexy: Smartphone,
  topup: CreditCard,
  withdrawal: Banknote,
  staff: Wrench,
  other: ArrowUpRight,
};

/** The title of a ledger line ("Online order", "Flexy Mobilis 0555…"), in the app language. */
export function useEntryTitle() {
  const { t } = useTranslation();
  return (e: WalletEntry) => {
    const label = entryLabel(e);
    return { label, text: String(t(label.key as never, label.params as never)) };
  };
}

function Amount({ value, hidden, className }: { value: number; hidden?: boolean; className?: string }) {
  const { formatCurrency } = useCurrency();
  const credit = value >= 0;
  return (
    <span className={cn("font-bold tabular-nums", credit ? "text-success" : "text-destructive", className)}>
      {hidden ? (
        MASK
      ) : (
        <Ltr>
          {credit ? "+" : "−"}
          {formatCurrency(Math.abs(value))}
        </Ltr>
      )}
    </span>
  );
}

/** One movement of the wallet. Opens what happened (`onOpen`). */
export function WalletEntryRow({ entry, hidden, onOpen }: { entry: WalletEntry; hidden?: boolean; onOpen: (e: WalletEntry) => void }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const fmtDate = useDateFormat();
  const title = useEntryTitle()(entry);
  const credit = entry.amount >= 0;
  const Icon = credit && entryCategory(entry.kind) === "other" ? ArrowDownLeft : ICON[entryCategory(entry.kind)];

  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className="flex w-full items-center gap-3 rounded-xl p-3 text-start transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", credit ? "bg-success/15 text-success" : "bg-primary/10 text-primary")}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {title.text}
          {title.label.phone && (
            <>
              {" "}
              <Ltr>{title.label.phone}</Ltr>
            </>
          )}
        </span>
        {title.label.note && <span className="block truncate text-xs text-muted-foreground">{title.label.note}</span>}
        <span className="block text-xs text-muted-foreground">{fmtDate(entry.created_at)}</span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <Amount value={entry.amount} hidden={hidden} className="text-sm" />
        {!hidden && (
          <span className="text-xs text-muted-foreground">
            {t("flexy.wallet.ledger.balanceAfter")} <Ltr>{formatCurrency(entry.balance_after)}</Ltr>
          </span>
        )}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
    </button>
  );
}

/** "What happened": everything Blink recorded about one movement. */
export function EntryDetailDialog({ entry, onClose }: { entry: WalletEntry | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const fmtDate = useDateFormat();
  const titleOf = useEntryTitle();

  return (
    <Dialog open={!!entry} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        {entry &&
          (() => {
            const title = titleOf(entry);
            const tx = entry.transaction ?? null;
            const order = entry.store_order ?? null;
            const flexy = entry.order;
            return (
              <>
                <DialogHeader>
                  <DialogTitle>
                    {title.text}
                    {title.label.phone && (
                      <>
                        {" "}
                        <Ltr>{title.label.phone}</Ltr>
                      </>
                    )}
                  </DialogTitle>
                  <DialogDescription>{t(entryExplanationKey(entry) as never)}</DialogDescription>
                </DialogHeader>

                <div className="rounded-2xl bg-muted/50 p-4 text-center">
                  <Amount value={entry.amount} className="text-3xl" />
                </div>

                <div className="divide-y">
                  <InfoRow label={t("money.wallet_detail_date")}>{fmtDate(entry.created_at)}</InfoRow>
                  <InfoRow label={t("money.wallet_detail_before")}>
                    <Ltr>{formatCurrency(balanceBefore(entry))}</Ltr>
                  </InfoRow>
                  <InfoRow label={t("money.wallet_detail_after")} strong>
                    <Ltr>{formatCurrency(entry.balance_after)}</Ltr>
                  </InfoRow>

                  {order && (
                    <>
                      <InfoRow label={t("money.wallet_detail_order")}>
                        <Ltr>{shortRef(order.id)}</Ltr>
                      </InfoRow>
                      {order.store_name && <InfoRow label={t("money.wallet_detail_store")}>{order.store_name}</InfoRow>}
                      {order.subtotal != null && (
                        <InfoRow label={t("money.wallet_detail_order_subtotal")}>
                          <Ltr>{formatCurrency(order.subtotal)}</Ltr>
                        </InfoRow>
                      )}
                      {order.subtotal != null && entry.kind === "order_earning" && order.subtotal - entry.amount > 0.005 && (
                        <InfoRow label={t("money.wallet_detail_commission")}>
                          <Ltr>−{formatCurrency(order.subtotal - entry.amount)}</Ltr>
                        </InfoRow>
                      )}
                    </>
                  )}

                  {flexy && (
                    <>
                      {flexy.operator && <InfoRow label={t("money.wallet_detail_operator")}>{flexy.operator}</InfoRow>}
                      {flexy.phone && (
                        <InfoRow label={t("money.wallet_detail_phone")}>
                          <Ltr>{flexy.phone}</Ltr>
                        </InfoRow>
                      )}
                      {flexy.voucher_name && <InfoRow label={t("money.wallet_detail_card")}>{flexy.voucher_name}</InfoRow>}
                    </>
                  )}

                  {tx && (
                    <>
                      <InfoRow label={t("money.wallet_detail_request")}>
                        <Ltr>{shortRef(tx.id)}</Ltr>
                      </InfoRow>
                      <InfoRow label={t("money.wallet_detail_requested")}>
                        <Ltr>{formatCurrency(tx.amount)}</Ltr>
                      </InfoRow>
                      {tx.fees > 0 && (
                        <InfoRow label={t("money.wallet_detail_fees")}>
                          <Ltr>{formatCurrency(tx.fees)}</Ltr>
                        </InfoRow>
                      )}
                      {tx.type === "withdrawal" && (
                        <InfoRow label={t("money.wallet_detail_cash_received")}>
                          <Ltr>{formatCurrency(tx.total)}</Ltr>
                        </InfoRow>
                      )}
                      {tx.shop_name && <InfoRow label={t("money.wallet_detail_agent")}>{tx.shop_name}</InfoRow>}
                      <InfoRow label={t("money.dues_status")}>{t(`money.status_${tx.status}` as never)}</InfoRow>
                    </>
                  )}

                  {entry.memo && !flexy && <InfoRow label={t("money.wallet_detail_note")}>{entry.memo}</InfoRow>}
                </div>
              </>
            );
          })()}
      </DialogContent>
    </Dialog>
  );
}

/** A list of movements with its own "what happened" dialog. */
export function WalletEntryList({ entries, hidden }: { entries: WalletEntry[]; hidden?: boolean }) {
  const [open, setOpen] = useState<WalletEntry | null>(null);
  return (
    <>
      {entries.map((e) => (
        <WalletEntryRow key={e.id} entry={e} hidden={hidden} onOpen={setOpen} />
      ))}
      <EntryDetailDialog entry={open} onClose={() => setOpen(null)} />
    </>
  );
}
