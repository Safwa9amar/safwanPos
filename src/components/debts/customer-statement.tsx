"use client";

import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import type { CustomerWithDetails, StatementDto } from "@/lib/blink/types/customers";
import { ageCustomerDebt } from "@/lib/debt-aging";
import { cn } from "@/lib/utils";
import { formatTicket, repairCreditAsCharge } from "@/lib/repairs";
import { downloadPdf, loadPrintSettings, printDocument, sheetPaperFor } from "@/lib/print";
import { statementBody, type StatementModel } from "@/lib/print/templates/statement";
import type { TFn } from "@/lib/print/templates/types";

interface CustomerStatementProps {
  customer: CustomerWithDetails;
  /** Lines, opening and closing balance, and the shop header — computed by blink-server. */
  statement: StatementDto;
  /** The selected range as `YYYY-MM-DD` ("" = open ended). */
  from: string;
  to: string;
}

export function CustomerStatement({ customer, statement, from, to }: CustomerStatementProps) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [isExporting, setIsExporting] = useState(false);
  const now = new Date();
  const shop = statement.shop;

  const repairById = new Map(customer.repairJobs.map((r) => [r.id, r]));
  const saleById = new Map(customer.sales.map((s) => [s.id, s]));

  // Only what moves the balance: the unpaid part of each credit sale, and every
  // payment or write-off that has not been voided (the server already did this).
  const lines = statement.lines.map((l) => {
    const repair = l.kind === "repair" ? repairById.get(l.id) : undefined;
    const description =
      l.kind === "sale"
        ? `${t("customers.sale")} #${l.ref ?? ""}`
        : l.kind === "repair"
          ? `${t("repairs.repair")} ${formatTicket(Number(l.ref))}${repair ? ` — ${repair.deviceModel}` : ""}`
          : l.kind === "write_off"
            ? t("debts.writtenOff")
            : t("customers.paymentReceived");
    return {
      date: new Date(l.date),
      description,
      charge: l.amount > 0 ? l.amount : 0,
      credit: l.amount < 0 ? -l.amount : 0,
      balance: l.balance,
    };
  });
  const opening = statement.opening_balance;

  const aging = ageCustomerDebt(
    customer.balance,
    [
      ...customer.sales.filter((s) => s.paymentType === "CREDIT" && !s.cancelledAt),
      ...customer.repairJobs.map(repairCreditAsCharge).filter((r) => r !== null),
    ],
    customer.createdAt,
    now
  );

  /** The statement as the print pipeline lays it out (A4/A5, never a till roll). */
  const buildRequest = () => {
    const settings = loadPrintSettings();
    const fmtDate = (d: Date) => format(d, "dd/MM/yyyy");
    const model: StatementModel = {
      t: t as unknown as TFn,
      shop: { name: shop.name, address: shop.address ?? null, phone: shop.phone ?? null, email: shop.email ?? null, logo: shop.logo ?? null },
      showLogo: settings.showLogo,
      dateText: format(now, "PPP"),
      rangeText: from || to ? `${from ? fmtDate(new Date(`${from}T00:00:00`)) : "…"} – ${to ? fmtDate(new Date(`${to}T00:00:00`)) : "…"}` : null,
      customer: { name: customer.name, phone: customer.phone ?? null, address: customer.address ?? null },
      balanceDue: formatCurrency(Math.max(0, customer.balance)),
      overdueText: aging.overdueAmount > 0 ? t("debts.overdueAmount", { amount: formatCurrency(aging.overdueAmount) }) : null,
      opening: formatCurrency(opening),
      lines: lines.map((l) => ({
        date: fmtDate(l.date),
        description: l.description,
        charge: l.charge ? formatCurrency(l.charge) : "",
        credit: l.credit ? formatCurrency(l.credit) : "",
        balance: formatCurrency(l.balance),
      })),
      closing:
        from || to
          ? { charge: formatCurrency(statement.total_charges), credit: formatCurrency(statement.total_credits), balance: formatCurrency(statement.closing_balance) }
          : null,
      unpaid: aging.entries.map((entry) => ({
        description: !entry.saleId
          ? t("debts.openingBalance")
          : repairById.has(entry.saleId)
            ? `${t("repairs.repair")} ${formatTicket(repairById.get(entry.saleId)!.ticketNumber)}`
            : `${t("customers.sale")} #${saleById.get(entry.saleId)?.receiptNo ?? ""}`,
        date: fmtDate(entry.date),
        due: `${t("debts.dueOn", { date: fmtDate(entry.dueDate) })}${entry.overdue ? ` · ${t("debts.overdue")}` : ""}`,
        amount: formatCurrency(entry.amount),
        overdue: entry.overdue,
      })),
    };
    return {
      body: statementBody(model),
      paper: sheetPaperFor(settings.paper),
      lang: i18n.language,
      title: `${t("debts.statementTitle")} — ${customer.name}`,
    };
  };

  const handlePrint = () => {
    printDocument(buildRequest()).catch((e) => console.error("Failed to print the statement:", e));
  };

  const handlePdf = async () => {
    setIsExporting(true);
    try {
      await downloadPdf({ ...buildRequest(), filename: `Statement-${customer.name}.pdf` });
    } catch (e) {
      console.error("Failed to build the statement PDF:", e);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white py-6 print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-between px-4 print:hidden">
        <Button variant="outline" asChild>
          <Link href={`/customers/${customer.id}`}>
            <ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
            {customer.name}
          </Link>
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handlePdf} disabled={isExporting}>
            <Download className="me-2 h-4 w-4" />
            {t("receipt.downloadPdfButton")}
          </Button>
          <Button onClick={handlePrint}>
            <Printer className="me-2 h-4 w-4" />
            {t("debts.print")}
          </Button>
        </div>
      </div>

      <form method="get" className="mx-auto mb-4 flex max-w-3xl flex-wrap items-end gap-3 px-4 print:hidden">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">{t("debts.statementFrom")}</span>
          <Input type="date" name="from" defaultValue={from} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">{t("debts.statementTo")}</span>
          <Input type="date" name="to" defaultValue={to} />
        </label>
        <Button type="submit" variant="outline">{t("debts.applyRange")}</Button>
        {(from || to) && (
          <Button variant="ghost" asChild>
            <Link href={`/customers/${customer.id}/statement`}>{t("debts.clearRange")}</Link>
          </Button>
        )}
      </form>

      <article className="mx-auto max-w-3xl bg-white text-black p-8 shadow print:shadow-none print:p-0 text-sm">
        <header className="flex items-start justify-between gap-6 border-b pb-4">
          <div>
            {shop.logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.logo} alt="" className="mb-2 h-12 w-auto" />
            )}
            <p className="text-lg font-bold">{shop.name || "Blink POS"}</p>
            {shop.address && <p>{shop.address}</p>}
            {shop.phone && <p>{shop.phone}</p>}
            {shop.email && <p>{shop.email}</p>}
          </div>
          <div className="text-end">
            <h1 className="text-2xl font-bold">{t("debts.statementTitle")}</h1>
            <p>{format(now, "PPP")}</p>
            {(from || to) && (
              <p className="text-neutral-600">
                {from ? format(new Date(`${from}T00:00:00`), "dd/MM/yyyy") : "…"} –{" "}
                {to ? format(new Date(`${to}T00:00:00`), "dd/MM/yyyy") : "…"}
              </p>
            )}
          </div>
        </header>

        <section className="flex justify-between gap-6 py-4">
          <div>
            <p className="text-xs uppercase text-neutral-500">{t("debts.statementFor")}</p>
            <p className="font-semibold">{customer.name}</p>
            {customer.phone && <p>{customer.phone}</p>}
            {customer.address && <p>{customer.address}</p>}
          </div>
          <div className="text-end">
            <p className="text-xs uppercase text-neutral-500">{t("debts.balanceDue")}</p>
            <p className="text-2xl font-bold">{formatCurrency(Math.max(0, customer.balance))}</p>
            {aging.overdueAmount > 0 && (
              <p className="font-semibold text-red-700">
                {t("debts.overdueAmount", { amount: formatCurrency(aging.overdueAmount) })}
              </p>
            )}
          </div>
        </section>

        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-start">
              <th className="py-2 text-start">{t("debts.date")}</th>
              <th className="py-2 text-start">{t("debts.description")}</th>
              <th className="py-2 text-end">{t("debts.charge")}</th>
              <th className="py-2 text-end">{t("debts.paid")}</th>
              <th className="py-2 text-end">{t("customers.balance")}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <td className="py-1.5" />
              <td className="py-1.5 italic">{t("debts.openingBalance")}</td>
              <td />
              <td />
              <td className="py-1.5 text-end tabular-nums">{formatCurrency(opening)}</td>
            </tr>
            {lines.map((line, i) => (
              <tr key={i} className="border-b break-inside-avoid">
                <td className="py-1.5">{format(line.date, "dd/MM/yyyy")}</td>
                <td className="py-1.5">{line.description}</td>
                <td className="py-1.5 text-end tabular-nums">
                  {line.charge ? formatCurrency(line.charge) : ""}
                </td>
                <td className="py-1.5 text-end tabular-nums">
                  {line.credit ? formatCurrency(line.credit) : ""}
                </td>
                <td className="py-1.5 text-end tabular-nums">{formatCurrency(line.balance)}</td>
              </tr>
            ))}
            {(from || to) && (
              <tr className="border-b font-semibold">
                <td className="py-1.5" />
                <td className="py-1.5">{t("debts.closingBalance")}</td>
                <td className="py-1.5 text-end tabular-nums">{formatCurrency(statement.total_charges)}</td>
                <td className="py-1.5 text-end tabular-nums">{formatCurrency(statement.total_credits)}</td>
                <td className="py-1.5 text-end tabular-nums">{formatCurrency(statement.closing_balance)}</td>
              </tr>
            )}
          </tbody>
        </table>

        {aging.entries.length > 0 && (
          <section className="mt-6 break-inside-avoid">
            <h2 className="mb-2 font-semibold">{t("debts.unpaidItems")}</h2>
            <table className="w-full border-collapse">
              <tbody>
                {aging.entries.map((entry, i) => (
                  <tr key={i} className={cn("border-b", entry.overdue && "font-semibold text-red-700")}>
                    <td className="py-1.5">
                      {!entry.saleId
                        ? t("debts.openingBalance")
                        : repairById.has(entry.saleId)
                          ? `${t("repairs.repair")} ${formatTicket(repairById.get(entry.saleId)!.ticketNumber)}`
                          : `${t("customers.sale")} #${saleById.get(entry.saleId)?.receiptNo ?? ""}`}
                    </td>
                    <td className="py-1.5">{format(entry.date, "dd/MM/yyyy")}</td>
                    <td className="py-1.5">
                      {t("debts.dueOn", { date: format(entry.dueDate, "dd/MM/yyyy") })}
                      {entry.overdue && ` · ${t("debts.overdue")}`}
                    </td>
                    <td className="py-1.5 text-end tabular-nums">{formatCurrency(entry.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <footer className="mt-8 border-t pt-4 text-xs text-neutral-500">
          {t("debts.statementFooter")}
        </footer>
      </article>
    </div>
  );
}
