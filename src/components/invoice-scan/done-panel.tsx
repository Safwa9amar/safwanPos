"use client";

import { Check, Loader2, Printer, ScanLine } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import Barcode from "react-barcode";
import { renderToStaticMarkup } from "react-dom/server";

import { getProductOptions } from "@/app/suppliers/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { SaveResult } from "@/lib/blink/types/invoice-scan";
import { LABEL_50x30, printDocument } from "@/lib/print";
import { stickerBody } from "@/lib/print/templates/repair";
import { formatNumber } from "@/lib/money";

export interface LabelItem {
  /** Store product id when the line pointed at an existing product. */
  id: string | null;
  title: string;
}

function barcodeSvg(value: string): string {
  if (!value) return "";
  try {
    return renderToStaticMarkup(<Barcode value={value} renderer="svg" width={1.6} height={36} fontSize={11} margin={0} />);
  } catch {
    return "";
  }
}

/** Summary of a saved scan, with shelf-label printing and a link to the purchase. */
export function DonePanel({ result, labelItems }: { result: SaveResult; labelItems: LabelItem[] }) {
  const { t, language, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const [printing, setPrinting] = useState(false);

  const purchaseHref =
    result.kind === "supplier" && result.supplier
      ? `/suppliers/${encodeURIComponent(result.supplier.id)}?po=${encodeURIComponent(result.purchase_id)}`
      : "/purchases";

  const printLabels = async () => {
    setPrinting(true);
    try {
      const found = await Promise.all(
        labelItems.map(async (item) => {
          const res = await getProductOptions(item.title);
          const options = res.products ?? [];
          return (
            options.find((o) => (item.id ? o.id === item.id : false)) ??
            options.find((o) => o.name.trim().toLowerCase() === item.title.trim().toLowerCase())
          );
        })
      );
      const seen = new Set<string>();
      const labels = found.filter((p): p is NonNullable<typeof p> => !!p && !seen.has(p.id) && !!seen.add(p.id));
      if (labels.length === 0) {
        toast({ title: t("invoice_scan.done.no_labels"), variant: "destructive" });
        return;
      }
      const body = labels
        .map(
          (p) =>
            `<div class="pd-copy" style="height:100%">${stickerBody({
              headline: formatCurrency(p.price),
              barcodeSvg: barcodeSvg(p.barcode),
              lines: [p.name],
            })}</div>`
        )
        .join("");
      await printDocument({
        body,
        paper: LABEL_50x30,
        lang: i18n.language,
        title: t("invoice_scan.done.print_labels"),
      });
    } catch (e) {
      console.error("Failed to print the labels:", e);
      toast({ title: t("invoice_scan.done.print_failed"), variant: "destructive" });
    } finally {
      setPrinting(false);
    }
  };

  const n = (v: number) => formatNumber(v, language);

  return (
    <Card className="mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
          <Check className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold">
            {result.invoice_number
              ? t("invoice_scan.done.title_no", { no: result.invoice_number })
              : t("invoice_scan.done.title")}
          </h2>
          <ul className="space-y-0.5 text-sm text-muted-foreground">
            <li>
              {t("invoice_scan.done.restocked", { products: n(result.products_restocked), units: n(result.units_received) })}
            </li>
            {result.products_created > 0 && (
              <li>{t("invoice_scan.done.created", { n: n(result.products_created) })}</li>
            )}
            {result.cost_updates > 0 && (
              <li>{t("invoice_scan.done.cost_updates", { n: n(result.cost_updates) })}</li>
            )}
            <li>
              {result.kind === "supplier" && result.supplier
                ? t("invoice_scan.done.supplier_balance", {
                    name: result.supplier.name,
                    balance: formatCurrency(result.supplier.balance),
                  })
                : t("invoice_scan.done.direct")}
            </li>
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={printLabels} disabled={printing}>
          {printing ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Printer className="me-2 h-4 w-4" />}
          {t("invoice_scan.done.print_labels")}
        </Button>
        <Button asChild>
          <Link href={purchaseHref}>{t("invoice_scan.done.view_purchase")}</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/purchases?scan=1">
            <ScanLine className="me-2 h-4 w-4" />
            {t("invoice_scan.done.scan_another")}
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t("invoice_scan.done.memory_note")}</p>
    </Card>
  );
}
