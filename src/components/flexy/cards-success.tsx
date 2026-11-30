"use client";

import { CheckCircle2, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintFlexy } from "@/hooks/use-print-flexy";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyCategory, FlexyOrder } from "@/lib/blink/types/flexy";
import { groupKey } from "@/lib/flexy";

import { CopyButton, ErrorNote, Ltr } from "./shared";

/**
 * The result of buying cards: the serial and key of each card in big monospace, with copy + print.
 * This is the ONE time the key is on screen in clear (lists mask it; managers can reveal it later, audited).
 */
export function CardsSuccess({
  orders,
  category,
  shopName,
  onNew,
}: {
  orders: FlexyOrder[];
  category: FlexyCategory;
  shopName?: string | null;
  onNew: () => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const print = usePrintFlexy();
  const delivered = orders.filter((o) => o.status === "sent" && o.voucher_key);
  const waiting = orders.filter((o) => o.status === "pending" || o.status === "unknown");
  const refused = orders.filter((o) => o.status === "refunded");

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      {delivered.length > 0 && (
        <div className="flex items-center gap-3 text-success">
          <CheckCircle2 className="h-8 w-8" aria-hidden />
          <h2 className="text-2xl font-bold">{t("flexy.cards.successTitle", { count: delivered.length })}</h2>
        </div>
      )}
      {delivered.map((o) => (
        <Card key={o.id} className="space-y-3 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-semibold">{o.voucher_name}</p>
            <Ltr className="font-bold tabular-nums">{formatCurrency(o.face_value)}</Ltr>
          </div>
          {o.voucher_serial && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{t("flexy.cards.serial")}</p>
              <Ltr className="block break-all font-mono text-lg font-bold">{o.voucher_serial}</Ltr>
            </div>
          )}
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{t("flexy.cards.key")}</p>
            <Ltr className="block break-all rounded-xl bg-muted p-3 font-mono text-2xl font-extrabold tracking-wider">{groupKey(o.voucher_key ?? "")}</Ltr>
          </div>
          <div className="flex flex-wrap gap-2">
            <CopyButton value={o.voucher_key ?? ""} label={t("flexy.cards.copyKey")} />
            {o.voucher_serial && <CopyButton value={o.voucher_serial} label={t("flexy.cards.copySerial")} />}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void print(o, { shopName, redeem: { link: category.redeem_link, instructions: category.redeem_instructions } })}
            >
              <Printer className="me-1.5 h-4 w-4" aria-hidden />
              {t("flexy.print.action")}
            </Button>
          </div>
        </Card>
      ))}

      {delivered.length > 0 && category.redeem_instructions && (
        <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
          {category.redeem_instructions}
          {category.redeem_link && (
            <>
              {" "}
              <Ltr className="font-medium text-primary">{category.redeem_link}</Ltr>
            </>
          )}
        </p>
      )}

      {waiting.length > 0 && <p className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">{t("flexy.cards.waiting", { count: waiting.length })}</p>}
      {refused.map((o) => (
        <ErrorNote key={o.id} code={o.error_code} message={o.error_message} />
      ))}

      <Button className="h-14 w-full text-lg" onClick={onNew}>
        {t("flexy.cards.another")}
      </Button>
    </div>
  );
}
