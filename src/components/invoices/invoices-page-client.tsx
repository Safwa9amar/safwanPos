"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileText, Loader2, Printer, Search } from "lucide-react";

import { CreateInvoiceDialog } from "@/components/invoices/create-invoice-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrency } from "@/hooks/use-currency";
import { useInvoicesList, useShopProfile } from "@/hooks/use-invoices";
import { usePrintInvoice } from "@/hooks/use-print-invoice";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { filterInvoices, statusOf, type InvoiceStatus, type InvoiceStatusRow } from "@/lib/invoice/list";
import { formatDateTime } from "@/lib/print/html";
import { loadInvoicePaper, type InvoicePaper } from "@/lib/print/invoice-paper";

const STATUS_VARIANT: Record<InvoiceStatus, "outline" | "secondary" | "destructive"> = { synced: "outline", waiting: "secondary", cancelled: "destructive" };

export function InvoicesPageClient() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const { loading, rows } = useInvoicesList();
  const shop = useShopProfile();
  const { print, savePdf } = usePrintInvoice();
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [paper, setPaper] = useState<InvoicePaper>("A4");
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<InvoiceStatusRow | null>(null);
  useEffect(() => setPaper(loadInvoicePaper()), []);

  const shown = useMemo(() => filterInvoices(rows, { query, from, to }), [rows, query, from, to]);

  const run = async (kind: "print" | "pdf", r: InvoiceStatusRow) => {
    if (!r.sale) return;
    setBusy(`${kind}:${r.invoice.id}`);
    try {
      await (kind === "print" ? print : savePdf)({ invoice: r.invoice, sale: r.sale, shop: shop ?? null, paper });
    } catch (e) {
      console.error("Failed to print the invoice:", e);
      toast({ variant: "destructive", title: t("invoices.dialog.printFailed") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><FileText className="h-6 w-6" />{t("invoices.page.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("invoices.page.description")}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="ps-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("invoices.page.searchPlaceholder")} aria-label={t("invoices.page.searchPlaceholder")} />
        </div>
        <label className="space-y-1 text-sm">
          <span className="block text-muted-foreground">{t("invoices.page.from")}</span>
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-muted-foreground">{t("invoices.page.to")}</span>
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : shown.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{rows.length === 0 ? t("invoices.page.empty") : t("invoices.page.noMatch")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("invoices.page.colNumber")}</TableHead>
                <TableHead>{t("invoices.page.colDate")}</TableHead>
                <TableHead>{t("invoices.page.colCustomer")}</TableHead>
                <TableHead className="text-end">{t("invoices.page.colTotal")}</TableHead>
                <TableHead>{t("invoices.page.colPayment")}</TableHead>
                <TableHead>{t("invoices.page.colStatus")}</TableHead>
                <TableHead className="text-end">{t("invoices.page.colActions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const status = statusOf(r);
                return (
                  <TableRow key={r.invoice.id}>
                    <TableCell className="font-medium"><button type="button" className="underline-offset-2 hover:underline" disabled={!r.sale} onClick={() => setOpen(r)}><bdi dir="ltr">{r.invoice.number}</bdi></button></TableCell>
                    <TableCell className="whitespace-nowrap"><bdi dir="ltr">{formatDateTime(r.invoice.issued_at, false)}</bdi></TableCell>
                    <TableCell className="max-w-[16rem] truncate"><bdi>{r.invoice.customer.name}</bdi></TableCell>
                    <TableCell className="whitespace-nowrap text-end tabular-nums">{formatCurrency(r.invoice.totals.ttc + r.invoice.stamp)}</TableCell>
                    <TableCell>{t(`invoices.mode.${r.invoice.payment_mode}` as never)}</TableCell>
                    <TableCell><Badge variant={STATUS_VARIANT[status]}>{t(`invoices.page.status.${status}` as never)}</Badge></TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button type="button" size="icon" variant="ghost" title={r.sale ? t("invoices.page.reprint") : t("invoices.page.noSaleLocally")} aria-label={t("invoices.page.reprint")} disabled={!r.sale || busy !== null} onClick={() => run("print", r)}>
                          {busy === `print:${r.invoice.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                        </Button>
                        <Button type="button" size="icon" variant="ghost" title={r.sale ? t("invoices.page.pdf") : t("invoices.page.noSaleLocally")} aria-label={t("invoices.page.pdf")} disabled={!r.sale || busy !== null} onClick={() => run("pdf", r)}>
                          {busy === `pdf:${r.invoice.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                        </Button>
                        <Button type="button" size="icon" variant="ghost" asChild title={t("invoices.page.openSale")} aria-label={t("invoices.page.openSale")}>
                          <Link href={`/reports/history?sale=${r.invoice.sale_id}`}><ExternalLink className="h-4 w-4" /></Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <CreateInvoiceDialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)} sale={open?.sale ?? null} />
    </div>
  );
}
