
"use client";

import { trackFeature } from "@/lib/usage";
import { useState, useMemo, useEffect } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { SaleHistoryRow, type SaleCancelReason, type SaleReturnRecord } from "./sale-history-types";
import { CancelSaleDialog } from "./cancel-sale-dialog";
import { ReturnSaleDialog } from "./return-sale-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CalendarIcon, Search, Eye, Download, MoreHorizontal, Ban, Undo2 } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrency } from "@/hooks/use-currency";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { Input } from "../ui/input";
import { DateRange } from "react-day-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import { type CancelSaleResult } from "@/app/reports/actions";
import { SaleDetailDialog } from "./sale-detail-dialog";
import { useAuth } from "@/context/auth-context";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "../ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { roundMoney } from "@/lib/money";
import { applyReturnPatch, type SaleReturnPatch } from "@/lib/blink/sale-returns";
import { patchLocalSaleReturn } from "@/lib/offline/sale-return-local";
import { addDrawerRefund } from "@/lib/offline/cash-drawer";
import { getDeviceId } from "@/lib/offline/db";
import { netAfterReturns } from "@/lib/sale-return";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDeepLink } from "@/hooks/use-deep-link";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { useSync } from "@/context/sync-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { SALES_LAST30_KEY, salesKey } from "@/lib/offline/reports-keys";
import { mergeSalesRows, sliceSalesSnapshot, unpackSales, type SalesSnapshot } from "@/lib/offline/sales-history-local";
import { loadSales, loadSalesLast30, salesForStorage } from "@/lib/offline/reports-loaders";
import { usePermission } from "@/hooks/use-permission";


export function SalesHistoryClient() {
  const { t, language } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const { db, syncNow } = useSync();
  const [searchTerm, setSearchTerm] = useState("");
  const [date, setDate] = useState<DateRange | undefined>({
    from: new Date(new Date().setDate(new Date().getDate() - 30)),
    to: new Date(),
  });
  const [selectedSale, setSelectedSale] = useState<SaleHistoryRow | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [saleToCancel, setSaleToCancel] = useState<SaleHistoryRow | null>(null);
  const [saleToReturn, setSaleToReturn] = useState<SaleHistoryRow | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "cancelled">("all");
  // Cancellations the server confirmed in this visit (until the saved copy is refetched).
  const [cancelled, setCancelled] = useState<Record<string, NonNullable<SaleHistoryRow["cancellation"]>>>({});
  // Returns the server confirmed in this visit (until the saved copy is refetched).
  const [returned, setReturned] = useState<Record<string, SaleReturnPatch>>({});

  // Each date range is its own saved copy; the default window (last 30 days) has a stable key, so it is there offline every day.
  const key = salesKey(date?.from, date?.to);
  const snap = useSnapshot<SalesSnapshot>(key, () => loadSales(date?.from, date?.to), { minRole: "perm:sales_history", forStorage: salesForStorage });
  // A range that was never opened can still be answered from the saved last 30 days when it lies inside them.
  const wide = useSnapshot<SalesSnapshot>(SALES_LAST30_KEY, () => loadSalesLast30(), { minRole: "perm:sales_history", forStorage: salesForStorage, enabled: snap.notSaved && key !== SALES_LAST30_KEY });
  const range = useMemo(() => ({ from: date?.from ?? new Date(0), to: date?.to ?? new Date() }), [date]);
  const saved = useMemo(() => snap.data ?? (snap.notSaved && wide.data ? sliceSalesSnapshot(wide.data, range) : null), [snap.data, snap.notSaved, wide.data, range]);
  const fromWiderCopy = !snap.data && !!saved;

  // Sales made on this till (the server may not have them yet) and the cancellations done here.
  const local = useLiveQuery(async () => (db ? await db.sales.toArray() : []), [db]);
  const { rows: sales, pending } = useMemo(() => {
    const merged = mergeSalesRows((saved ? unpackSales(saved) : []), local ?? [], range);
    return { rows: merged.rows.map((r) => applyReturnPatch(cancelled[r.id] && !r.cancellation ? { ...r, cancellation: cancelled[r.id] } : r, returned[r.id])), pending: merged.pending };
  }, [saved, local, range, cancelled, returned]);
  const isLoading = snap.loading;

  // /reports/history?sale=<id>: open that sale (when it is in the loaded date range)
  useDeepLink("sale", (id) => {
    const s = sales.find((x) => x.id === id);
    if (s) {
      setSelectedSale(s);
      setIsDetailOpen(true);
    }
  }, !isLoading);

  useEffect(() => {
    if (snap.error) toast({ variant: 'destructive', title: t('history.error'), description: snap.error });
  }, [snap.error, toast, t]);

  const filteredSales = useMemo(() => {
    return sales.filter(sale => {
      if (statusFilter === "completed" && sale.cancellation) return false;
      if (statusFilter === "cancelled" && !sale.cancellation) return false;
      const search = searchTerm.toLowerCase();
      return (
        sale.receiptNo.toLowerCase().includes(search) ||
        sale.customer?.name?.toLowerCase().includes(search) ||
        sale.paymentType.toLowerCase().includes(search)
      );
    });
  }, [sales, searchTerm, statusFilter]);
  
  const handleViewDetails = (sale: SaleHistoryRow) => {
    setSelectedSale(sale);
    setIsDetailOpen(true);
  };
  
  /** The server cancelled it: flag the row in place (it stays in the list). */
  const handleCancelled = (saleId: string, reason: SaleCancelReason, note: string, result: CancelSaleResult) => {
    const cancellation = {
      at: new Date(),
      byName: user?.name ?? null,
      reason,
      note: note || null,
      refundCash: result.refundCash,
      refundCredit: result.refundCredit,
    };
    setCancelled(prev => ({ ...prev, [saleId]: cancellation }));
    void snap.refresh();
    setSelectedSale(prev => (prev && prev.id === saleId ? { ...prev, cancellation } : prev));
  };

  /** The server took the return: show it on the row now, patch this PC's copy of the sale, refetch, and sync so stock and balances refresh. */
  const handleReturned = (sale: SaleHistoryRow, patch: SaleReturnPatch, record: SaleReturnRecord) => {
    setReturned(prev => ({ ...prev, [sale.id]: patch }));
    setSelectedSale(prev => (prev && prev.id === sale.id ? applyReturnPatch(prev, patch) : prev));
    void (async () => {
      if (db) await patchLocalSaleReturn(db, sale.id, sale.items, patch).catch(() => false);
      // The cash handed back leaves THIS till's drawer, whichever till made the sale.
      if (db && record.refundCash > 0) {
        const deviceId = await getDeviceId(db).catch(() => null);
        if (deviceId) await addDrawerRefund(db, deviceId, { id: record.id, at: new Date().toISOString(), amount: record.refundCash }).catch(() => false);
      }
      void snap.refresh();
      syncNow();
    })();
  };

  const canReturn = usePermission('sale_return');
  const canCancel = usePermission('sale_cancel');

  const getStatusVariant = (status: string) => {
    switch (status) {
      case 'CREDIT': return 'destructive';
      case 'CARD': return 'secondary';
      case 'CASH':
      default:
        return 'outline';
    }
  };

  /**
   * Escapes one CSV field.
   *
   * Every field is quoted and embedded quotes are doubled, because product and
   * customer names are free text and a single `"` or `,` would otherwise shift
   * every later column of that row.
   *
   * The leading apostrophe guards against CSV formula injection: a customer
   * named `=HYPERLINK(...)` is a live formula the moment the owner opens the
   * export in Excel or Sheets. Same class of problem as the report HTML —
   * attacker-controlled text reaching an interpreter.
   */
  const csvField = (value: string | number | null | undefined) => {
    const raw = value === null || value === undefined ? "" : String(value);
    const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${guarded.replace(/"/g, '""')}"`;
  };

  /** Exports exactly what is on screen — the current date range and search. */
  const handleExportCSV = () => {
    if (filteredSales.length === 0) {
      toast({ variant: 'destructive', title: t('history.exportEmpty') });
      return;
    }

    const headers = [
      t('history.date'),
      t('history.saleId'),
      t('history.customer'),
      t('history.cashier'),
      t('history.paymentType'),
      t('pos.subtotal'),
      t('receipt.discount'),
      t('history.total'),
      t('pos.amountPaid'),
      t('history.status'),
    ];

    const rows = filteredSales.map(sale => [
      format(new Date(sale.saleDate), "yyyy-MM-dd HH:mm"),
      sale.receiptNo,
      sale.customer?.name || t('history.walkInCustomer'),
      sale.cashier?.name || "-",
      sale.paymentType,
      // Money goes out as plain numbers, not formatted currency: a spreadsheet
      // has to be able to sum the column.
      sale.totalAmount,
      sale.discount,
      roundMoney(sale.totalAmount - sale.discount),
      sale.amountPaid,
      sale.cancellation ? t('history.cancelled') : t('history.completed'),
    ]);

    const csv = [headers, ...rows].map(row => row.map(csvField).join(",")).join("\r\n");

    // The BOM is what makes Excel read the file as UTF-8; without it Arabic
    // names and the currency symbols arrive as mojibake.
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    trackFeature("report.export");
    anchor.href = url;
    const from = date?.from ? format(date.from, "yyyy-MM-dd") : "start";
    const to = date?.to ? format(date.to, "yyyy-MM-dd") : "today";
    anchor.download = `sales-history-${from}_${to}.csv`;
    // Firefox only follows the click when the anchor is in the document, and it
    // needs the object URL to outlive the click, hence the deferred revoke —
    // without it the blob leaks until the page is reloaded.
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  };

  const { formatCurrency } = useCurrency();

  /** The row's actions menu — shared by the table row and the phone card. */
  const renderActions = (sale: SaleHistoryRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 p-0">
          <MoreHorizontal className="h-4 w-4"/>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => handleViewDetails(sale)}>
          <Eye className="me-2 h-4 w-4" />
          {t('history.viewDetails')}
        </DropdownMenuItem>
        {canReturn && !sale.cancellation && !pending.has(sale.id) && (
          <DropdownMenuItem onClick={() => setSaleToReturn(sale)}>
            <Undo2 className="me-2 h-4 w-4" />
            {t('history.returnItems')}
          </DropdownMenuItem>
        )}
        {canCancel && !sale.cancellation && !((sale.returnedAmount ?? 0) > 0 || returned[sale.id]) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setSaleToCancel(sale)}
              className="text-destructive focus:text-destructive focus:bg-destructive/10"
            >
              <Ban className="me-2 h-4 w-4" />
              {t('history.cancelSale')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('history.title')}</CardTitle>
          <CardDescription>{t('history.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col md:flex-row justify-between md:items-center gap-4 mb-4">
            <div className="relative w-full md:w-1/3">
              <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder={t('history.searchPlaceholder')}
                className="ps-9"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
                <div className="flex rounded-md border p-0.5 max-w-full" role="group" aria-label={t('history.status')}>
                  {(["all", "completed", "cancelled"] as const).map((f) => (
                    <Button
                      key={f}
                      type="button"
                      size="sm"
                      variant={statusFilter === f ? "secondary" : "ghost"}
                      className="h-8 px-3"
                      aria-pressed={statusFilter === f}
                      onClick={() => setStatusFilter(f)}
                    >
                      {t(`history.filter.${f}`)}
                    </Button>
                  ))}
                </div>
                <Popover>
                    <PopoverTrigger asChild>
                    <Button
                        id="date"
                        variant={"outline"}
                        className={cn(
                        "w-full sm:w-[300px] justify-start text-start font-normal",
                        !date && "text-muted-foreground"
                        )}
                    >
                        <CalendarIcon className="me-2 h-4 w-4" />
                        {date?.from ? (
                        date.to ? (
                            <>{format(date.from, "LLL dd, y")} - {format(date.to, "LLL dd, y")}</>
                        ) : (
                            format(date.from, "LLL dd, y")
                        )
                        ) : (
                        <span>{t('history.pickDate')}</span>
                        )}
                    </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto max-w-[calc(100vw-1rem)] p-0" align="end">
                    <Calendar
                        initialFocus
                        mode="range"
                        defaultMonth={date?.from}
                        selected={date}
                        onSelect={setDate}
                        numberOfMonths={isMobile ? 1 : 2}
                    />
                    </PopoverContent>
                </Popover>
                 <Button variant="outline" size="icon" onClick={handleExportCSV} title={t('history.exportCsv')} aria-label={t('history.exportCsv')}>
                    <Download className="h-4 w-4" />
                </Button>
            </div>
          </div>
          <SavedDataNote savedAt={fromWiderCopy ? wide.savedAt : snap.savedAt} fromCache={fromWiderCopy ? true : snap.fromCache} className="mb-4" />
          {saved?.truncated && (snap.fromCache || fromWiderCopy) && (
            <p className="mb-4 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">
              {t("reports.history.truncated", { date: new Date(saved.from).toLocaleDateString(language) })}
            </p>
          )}
          <ul className="space-y-2 md:hidden">
            {filteredSales.map((sale) => (
              <li key={sale.id} className={cn("rounded-lg border p-3", sale.cancellation && "text-muted-foreground bg-muted/30")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs"><bdi>#{sale.receiptNo}</bdi></span>
                      {pending.has(sale.id) && (
                        <Badge variant="outline">{t('reports.history.notSent')}</Badge>
                      )}
                      {sale.cancellation && (
                        <Badge variant="outline" className="border-destructive text-destructive">{t('history.cancelled')}</Badge>
                      )}
                      {!sale.cancellation && (sale.returnedAmount ?? 0) > 0 && (
                        <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">{t('history.partlyReturned')}</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{format(new Date(sale.saleDate), "PPp")}</p>
                  </div>
                  <div className="shrink-0">{renderActions(sale)}</div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 text-sm">
                    <p className="truncate">{sale.customer?.name || t('history.walkInCustomer')}</p>
                    {sale.cashier?.name && <p className="truncate text-xs text-muted-foreground">{sale.cashier.name}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={cn("whitespace-nowrap font-medium tabular-nums", sale.cancellation && "line-through")}>{formatCurrency(netAfterReturns(sale.totalAmount, sale.discount, sale.returnedAmount))}</span>
                    {!sale.cancellation && (sale.returnedAmount ?? 0) > 0 && (
                      <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{t('history.returnedNet', { amount: formatCurrency(sale.returnedAmount ?? 0) })}</span>
                    )}
                    <Badge variant={getStatusVariant(sale.paymentType)}>{sale.paymentType}</Badge>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('history.saleId')}</TableHead>
                <TableHead>{t('history.date')}</TableHead>
                <TableHead>{t('history.customer')}</TableHead>
                <TableHead>{t('history.cashier')}</TableHead>
                <TableHead>{t('history.paymentType')}</TableHead>
                <TableHead className="text-end">{t('history.total')}</TableHead>
                <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSales.map((sale) => (
                <TableRow key={sale.id} className={cn(sale.cancellation && "text-muted-foreground bg-muted/30")}>
                  <TableCell className="font-mono text-xs">
                    <bdi>#{sale.receiptNo}</bdi>
                    {pending.has(sale.id) && (
                      <Badge variant="outline" className="ms-2">{t('reports.history.notSent')}</Badge>
                    )}
                    {sale.cancellation && (
                      <Badge variant="outline" className="ms-2 border-destructive text-destructive">{t('history.cancelled')}</Badge>
                    )}
                    {!sale.cancellation && (sale.returnedAmount ?? 0) > 0 && (
                      <Badge variant="outline" className="ms-2 border-amber-500 text-amber-700 dark:text-amber-400">{t('history.partlyReturned')}</Badge>
                    )}
                  </TableCell>
                  <TableCell>{format(new Date(sale.saleDate), "PPp")}</TableCell>
                  <TableCell>{sale.customer?.name || t('history.walkInCustomer')}</TableCell>
                  {/* Null for sales made before cashier attribution existed,
                      and for sales the owner rang up themselves. */}
                  <TableCell>{sale.cashier?.name || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={getStatusVariant(sale.paymentType)}>{sale.paymentType}</Badge>
                  </TableCell>
                  {/* `totalAmount` is the pre-discount subtotal; what the shop
                      actually took is net of the sale-level discount. */}
                  <TableCell className={cn("text-end font-medium", sale.cancellation && "line-through")}>{formatCurrency(netAfterReturns(sale.totalAmount, sale.discount, sale.returnedAmount))}
                    {!sale.cancellation && (sale.returnedAmount ?? 0) > 0 && (
                      <div className="whitespace-nowrap text-xs font-normal text-muted-foreground">{t('history.returnedNet', { amount: formatCurrency(sale.returnedAmount ?? 0) })}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {renderActions(sale)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          {snap.notSaved && !saved && <NotSavedYet onRetry={() => void snap.refresh()} />}
          {filteredSales.length === 0 && !isLoading && !(snap.notSaved && !saved) && (
            <p className="empty-text text-center text-muted-foreground py-12">{t('history.noSales')}</p>
          )}
          {isLoading && (
             <p className="empty-text text-center text-muted-foreground py-12">{t('inventory.saving')}</p>
          )}
        </CardContent>
      </Card>
      
      <SaleDetailDialog 
          sale={selectedSale}
          isOpen={isDetailOpen}
          onOpenChange={setIsDetailOpen}
      />

      <ReturnSaleDialog
          sale={saleToReturn}
          onOpenChange={(open) => { if (!open) setSaleToReturn(null); }}
          onReturned={handleReturned}
      />

      <CancelSaleDialog
          sale={saleToCancel}
          onOpenChange={(open) => { if (!open) setSaleToCancel(null); }}
          onCancelled={handleCancelled}
      />
    </div>
  );
}
