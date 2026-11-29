"use client";

import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { CustomerWithDetails } from "@/types";
import { ageCustomerDebt } from "@/lib/debt-aging";
import { roundMoney, sumMoney } from "@/lib/money";
import { shortId } from "@/lib/short-id";
import { cn } from "@/lib/utils";
import { formatTicket, repairCreditAsCharge } from "@/lib/repairs";

interface StatementLine {
  date: Date;
  description: string;
  charge: number;
  credit: number;
  balance: number;
}

interface CustomerStatementProps {
  customer: CustomerWithDetails;
  shop: {
    name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    logoUrl: string | null;
  } | null;
}

export function CustomerStatement({ customer, shop }: CustomerStatementProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const now = new Date();

  // Only what moves the balance: the unpaid part of each credit sale, and
  // every payment or write-off that has not been voided.
  const movements = [
    ...customer.sales
      .filter((s) => s.paymentType === "CREDIT")
      .map((s) => ({
        date: new Date(s.saleDate),
        description: `${t("customers.sale")} #${shortId(s.id)}`,
        charge: roundMoney(s.totalAmount - s.discount - s.amountPaid),
        credit: 0,
      }))
      .filter((m) => m.charge > 0),
    ...customer.repairJobs
      .filter((r) => r.creditAmount > 0)
      .map((r) => ({
        date: new Date(r.collectedAt ?? r.updatedAt),
        description: `${t("repairs.repair")} ${formatTicket(r.ticketNumber)} — ${r.deviceModel}`,
        charge: roundMoney(r.creditAmount),
        credit: 0,
      })),
    ...customer.payments
      .filter((p) => !p.voidedAt)
      .map((p) => ({
        date: new Date(p.paymentDate),
        description:
          p.kind === "WRITE_OFF" ? t("debts.writtenOff") : t("customers.paymentReceived"),
        charge: 0,
        credit: roundMoney(p.amount),
      })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  // Whatever the recorded movements do not explain was owed before them.
  const opening = roundMoney(
    customer.balance -
      sumMoney(movements.map((m) => m.charge)) +
      sumMoney(movements.map((m) => m.credit))
  );

  const lines = movements.reduce<StatementLine[]>((acc, m) => {
    const previous = acc.length ? acc[acc.length - 1].balance : opening;
    acc.push({ ...m, balance: roundMoney(previous + m.charge - m.credit) });
    return acc;
  }, []);

  const repairById = new Map(customer.repairJobs.map((r) => [r.id, r]));
  const aging = ageCustomerDebt(
    customer.balance,
    [
      ...customer.sales.filter((s) => s.paymentType === "CREDIT"),
      ...customer.repairJobs.map(repairCreditAsCharge).filter((r) => r !== null),
    ],
    customer.createdAt,
    now
  );

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white py-6 print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-between px-4 print:hidden">
        <Button variant="outline" asChild>
          <Link href={`/customers/${customer.id}`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            {customer.name}
          </Link>
        </Button>
        <Button onClick={() => window.print()}>
          <Printer className="mr-2 h-4 w-4" />
          {t("debts.print")}
        </Button>
      </div>

      <article className="mx-auto max-w-3xl bg-white text-black p-8 shadow print:shadow-none print:p-0 text-sm">
        <header className="flex items-start justify-between gap-6 border-b pb-4">
          <div>
            {shop?.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.logoUrl} alt="" className="mb-2 h-12 w-auto" />
            )}
            <p className="text-lg font-bold">{shop?.name || "SafwanPOS"}</p>
            {shop?.address && <p>{shop.address}</p>}
            {shop?.phone && <p>{shop.phone}</p>}
            {shop?.email && <p>{shop.email}</p>}
          </div>
          <div className="text-end">
            <h1 className="text-2xl font-bold">{t("debts.statementTitle")}</h1>
            <p>{format(now, "PPP")}</p>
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
                          : `${t("customers.sale")} #${shortId(entry.saleId)}`}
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
