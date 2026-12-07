"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { totals, type CountProduct, type CountSession } from "@/lib/stock-count";
import type { Failure } from "@/components/inventory/count/review-step";

interface Props {
  session: CountSession;
  products: Map<string, CountProduct>;
  failures: Failure[];
  onDone: () => void;
}

/** Print only the summary: a class on <body> switches the print styles (globals.css) on for the duration. */
function printSummary() {
  document.body.classList.add("printing-count");
  const off = () => {
    document.body.classList.remove("printing-count");
    window.removeEventListener("afterprint", off);
  };
  window.addEventListener("afterprint", off);
  window.print();
}

/** The end of a count: what was applied, what failed, the value of the surplus and the shortage. */
export function SummaryStep({ session, products, failures, onDone }: Props) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const lines = Object.entries(session.applied).map(([id, l]) => ({ id, name: products.get(id)?.name ?? id, ...l }));
  const sum = totals(lines);
  const when = new Date(session.startedAt).toLocaleString();

  return (
    <div className="space-y-4">
      <div className="count-print space-y-4">
        <div>
          <h2 className="text-lg font-semibold">{t("stockCount.summaryTitle")}</h2>
          <p className="text-sm text-muted-foreground">{when}</p>
          {session.note && <p className="mt-1 text-sm">{session.note}</p>}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <p className="text-sm">
            {t("stockCount.appliedCount", { count: lines.length })} · {t("stockCount.failedCount", { count: failures.length })}
          </p>
          <p className="text-sm tabular-nums">
            {t("stockCount.surplus")}: <span className="whitespace-nowrap">+{sum.surplusUnits} ({formatCurrency(sum.surplusValue)})</span>
            {" · "}
            {t("stockCount.shortage")}: <span className="whitespace-nowrap">-{sum.shortageUnits} ({formatCurrency(sum.shortageValue)})</span>
          </p>
        </div>
        {lines.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-1 pe-2 text-start font-medium">{t("stockCount.product")}</th>
                  <th className="py-1 pe-2 text-end font-medium">{t("stockCount.difference")}</th>
                  <th className="py-1 pe-2 text-end font-medium">{t("stockCount.value")}</th>
                  <th className="py-1 text-start font-medium">{t("inventory.stock.reasonLabel")}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="py-1 pe-2">{l.name}</td>
                    <td className="py-1 pe-2 text-end tabular-nums whitespace-nowrap" dir="ltr">
                      {l.diff > 0 ? `+${l.diff}` : l.diff}
                    </td>
                    <td className="py-1 pe-2 text-end tabular-nums whitespace-nowrap">{formatCurrency(Math.abs(l.value))}</td>
                    <td className="py-1">{t(`inventory.stock.sub.${l.reason}` as never)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {failures.length > 0 && (
          <ul className="list-disc ps-5 text-sm text-destructive">
            {failures.map((f) => (
              <li key={f.id}>
                {f.name}: {f.error}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={printSummary}>
          <Printer className="me-2 h-4 w-4" />
          {t("stockCount.print")}
        </Button>
        <Button onClick={onDone}>{t("stockCount.done")}</Button>
      </div>
    </div>
  );
}
