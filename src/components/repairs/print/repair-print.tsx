"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Barcode from "react-barcode";
import { format } from "date-fns";
import { ArrowLeft, Download, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { LABEL_50x30, downloadPdf, loadPrintSettings, printDocument, rollPaperFor } from "@/lib/print";
import { repairTicketBody, stickerBody } from "@/lib/print/templates/repair";
import type { TFn } from "@/lib/print/templates/types";
import { isProvisional, ticketLabel } from "@/lib/offline/repairs-data";
import { sumMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { RepairJobDetail } from "@/app/repairs/actions";

interface RepairPrintProps {
  job: RepairJobDetail;
  shop: {
    name: string | null;
    address: string | null;
    phone: string | null;
    logoUrl: string | null;
    invoiceFooter: string | null;
  } | null;
  mode: "ticket" | "label";
}

/** Sticker size for the device label. */
const LABEL_WIDTH_MM = 50;
const LABEL_HEIGHT_MM = 30;

export function RepairPrint({ job, shop, mode }: RepairPrintProps) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const pageRef = useRef<HTMLDivElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const ticket = ticketLabel(job);
  const provisional = isProvisional(job);

  /** The barcode the preview already drew, reused so print and screen match. */
  const barcodeSvg = () => pageRef.current?.querySelector<SVGElement>("[data-pd-barcode] svg")?.outerHTML ?? "";

  const buildRequest = () => {
    const settings = loadPrintSettings();
    const lang = i18n.language;
    if (mode === "label") {
      return {
        body: stickerBody({
          headline: ticket,
          headlineEnd: job.boxNumber !== null ? `#${job.boxNumber}` : undefined,
          barcodeSvg: barcodeSvg(),
          lines: [job.customerName, job.customerPhone, job.deviceModel, ...(provisional ? [t("repairs.offline.provisional").toUpperCase()] : [])],
        }),
        paper: LABEL_50x30,
        lang,
        title: `${t("repairPrint.label")} ${ticket}`,
      };
    }
    const deposit = sumMoney(job.payments.filter((p) => p.kind === "DEPOSIT").map((p) => p.amount));
    const dt = (d: Date | string) => format(new Date(d), "dd/MM/yyyy HH:mm");
    return {
      body: repairTicketBody({
        t: t as unknown as TFn,
        shop,
        showLogo: settings.showLogo,
        showFooter: settings.showFooter,
        ticket,
        provisionalNote: provisional ? t("repairs.offline.provisionalPrint") : undefined,
        barcodeSvg: barcodeSvg(),
        receivedAt: dt(job.createdAt),
        boxNumber: job.boxNumber,
        customerName: job.customerName,
        customerPhone: job.customerPhone,
        deviceModel: job.deviceModel,
        imei: job.imei,
        reportedProblem: job.reportedProblem,
        deviceCondition: job.deviceCondition,
        accessories: job.accessories,
        estimate: job.estimatedCost !== null ? formatCurrency(job.estimatedCost) : null,
        deposit: deposit > 0 ? formatCurrency(deposit) : null,
        warranty: job.warrantyDays > 0 ? t("repairPrint.warrantyDays", { count: job.warrantyDays }) : t("repairPrint.noWarranty"),
        collected:
          job.status === "COLLECTED"
            ? {
                on: job.collectedAt ? dt(job.collectedAt) : null,
                total: formatCurrency(job.totals.total),
                paid: formatCurrency(job.totals.paid),
                onAccount: job.totals.credit > 0 ? formatCurrency(job.totals.credit) : null,
                warrantyUntil: job.warranty.until ? format(job.warranty.until, "dd/MM/yyyy") : null,
              }
            : null,
      }),
      paper: rollPaperFor(settings.paper),
      lang,
      title: `${t("repairPrint.repairTicket")} ${ticket}`,
    };
  };

  const handlePrint = () => {
    printDocument({ ...buildRequest(), copies: 1 }).catch((e) => console.error("Failed to print:", e));
  };

  const handlePdf = async () => {
    setIsExporting(true);
    try {
      await downloadPdf({ ...buildRequest(), filename: `${mode === "label" ? "Label" : "Ticket"}-${ticket}.pdf` });
    } catch (e) {
      console.error("Failed to build the PDF:", e);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-muted/40 py-6">

      <div className="mx-auto mb-4 flex max-w-md flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <Button variant="outline" asChild>
          <Link href={`/repairs/${job.id}`}>
            <ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
            {ticket}
          </Link>
        </Button>
        <div className="flex gap-1 rounded-md border bg-background p-1">
          <Button size="sm" variant={mode === "ticket" ? "secondary" : "ghost"} asChild>
            <Link href={`/repairs/${job.id}/print?type=ticket`} replace>{t("repairPrint.ticket")}</Link>
          </Button>
          <Button size="sm" variant={mode === "label" ? "secondary" : "ghost"} asChild>
            <Link href={`/repairs/${job.id}/print?type=label`} replace>{t("repairPrint.label")}</Link>
          </Button>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handlePdf} disabled={isExporting}>
            <Download className="me-2 h-4 w-4" />
            {t("receipt.downloadPdfButton")}
          </Button>
          <Button onClick={handlePrint}>
            <Printer className="me-2 h-4 w-4" />
            {t("repairPrint.print")}
          </Button>
        </div>
      </div>

      {mode === "ticket" ? (
        <Ticket job={job} shop={shop} ticket={ticket} />
      ) : (
        <Label job={job} ticket={ticket} provisional={provisional} />
      )}
    </div>
  );
}

function Ticket({
  job,
  shop,
  ticket,
}: {
  job: RepairJobDetail;
  shop: RepairPrintProps["shop"];
  ticket: string;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const deposit = sumMoney(job.payments.filter((p) => p.kind === "DEPOSIT").map((p) => p.amount));
  const collected = job.status === "COLLECTED";

  return (
    <div
      className="mx-auto bg-white p-3 font-mono text-[11px] leading-snug text-black shadow print:p-0 print:shadow-none"
      style={{ width: "80mm" }}
    >
      <div className="text-center">
        {shop?.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shop.logoUrl} alt="" className="mx-auto mb-1 h-10 w-auto" onError={(e) => (e.currentTarget.style.display = "none")} />
        )}
        <p className="text-sm font-bold">{shop?.name || "SafwanPOS"}</p>
        {shop?.address && <p>{shop.address}</p>}
        {shop?.phone && <p>{shop.phone}</p>}
      </div>

      <Divider />
      <p className="text-center text-[10px] uppercase">{t("repairPrint.repairTicket")}</p>
      <p className="text-center text-2xl font-bold tracking-wide">{ticket}</p>
      <div className="flex justify-center" data-pd-barcode>
        <Barcode value={ticket} format="CODE128" height={36} width={1.4} fontSize={0} margin={2} displayValue={false} />
      </div>
      {isProvisional(job) && <p className="text-center text-[10px] font-bold">{t("repairs.offline.provisionalPrint")}</p>}
      <Row label={t("repairPrint.received")} value={format(new Date(job.createdAt), "dd/MM/yyyy HH:mm")} />
      {job.boxNumber !== null && <Row label={t("repairPrint.box")} value={`#${job.boxNumber}`} />}

      <Divider />
      <Row label={t("repairPrint.customer")} value={job.customerName} />
      <Row label={t("repairPrint.phone")} value={job.customerPhone} />

      <Divider />
      <Row label={t("repairPrint.device")} value={job.deviceModel} />
      {job.imei && <Row label={t("repairPrint.imei")} value={job.imei} />}
      <Block label={t("repairPrint.problem")} value={job.reportedProblem} />
      {job.deviceCondition && <Block label={t("repairPrint.condition")} value={job.deviceCondition} />}
      {job.accessories && <Block label={t("repairPrint.accessories")} value={job.accessories} />}

      <Divider />
      {job.estimatedCost !== null && (
        <Row label={t("repairPrint.estimate")} value={formatCurrency(job.estimatedCost)} />
      )}
      {deposit > 0 && <Row label={t("repairPrint.deposit")} value={formatCurrency(deposit)} />}
      <Row
        label={t("repairPrint.warranty")}
        value={job.warrantyDays > 0 ? t("repairPrint.warrantyDays", { count: job.warrantyDays }) : t("repairPrint.noWarranty")}
      />

      {collected && (
        <>
          <Divider />
          <p className="font-bold">{t("repairPrint.collected")}</p>
          {job.collectedAt && (
            <Row label={t("repairPrint.collectedOn")} value={format(new Date(job.collectedAt), "dd/MM/yyyy HH:mm")} />
          )}
          <Row label={t("repairPrint.total")} value={formatCurrency(job.totals.total)} bold />
          <Row label={t("repairPrint.paid")} value={formatCurrency(job.totals.paid)} />
          {job.totals.credit > 0 && (
            <Row label={t("repairPrint.onAccount")} value={formatCurrency(job.totals.credit)} />
          )}
          {job.warranty.until && (
            <Row label={t("repairPrint.warrantyUntil")} value={format(job.warranty.until, "dd/MM/yyyy")} />
          )}
        </>
      )}

      <Divider />
      <p className="text-center text-[10px]">{t("repairPrint.terms")}</p>
      {shop?.invoiceFooter && <p className="mt-1 text-center text-[10px]">{shop.invoiceFooter}</p>}
    </div>
  );
}

function Label({ job, ticket, provisional }: { job: RepairJobDetail; ticket: string; provisional: boolean }) {
  const { t } = useTranslation();
  return (
    <div
      className="mx-auto flex flex-col overflow-hidden bg-white px-[1.5mm] py-[1mm] font-sans leading-tight text-black shadow print:shadow-none"
      style={{ width: `${LABEL_WIDTH_MM}mm`, height: `${LABEL_HEIGHT_MM}mm` }}
    >
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-bold">{ticket}</span>
        {job.boxNumber !== null && <span className="text-[10px] font-bold">#{job.boxNumber}</span>}
      </div>
      <div className="-my-[0.5mm] flex justify-center" data-pd-barcode>
        <Barcode value={ticket} format="CODE128" height={22} width={1.1} margin={0} displayValue={false} />
      </div>
      <p className="truncate text-[8px] font-semibold">{job.customerName}</p>
      <p className="truncate text-[8px]">{job.customerPhone}</p>
      <p className="truncate text-[8px]">{job.deviceModel}</p>
      {provisional && <p className="truncate text-[7px] font-bold">{t("repairs.offline.provisional").toUpperCase()}</p>}
    </div>
  );
}

function Divider() {
  return <div className="my-1.5 border-t border-dashed border-black" />;
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-2", bold && "font-bold")}>
      <span>{label}</span>
      <span className="text-end">{value}</span>
    </div>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-0.5">
      <span className="font-semibold">{label}: </span>
      <span className="whitespace-pre-wrap break-words">{value}</span>
    </div>
  );
}
