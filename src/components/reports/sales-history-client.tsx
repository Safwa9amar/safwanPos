
"use client";

import { useState, useMemo, useEffect } from "react";
import { SaleHistoryRow } from "./sale-history-types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CalendarIcon, Search, Eye, Download, MoreHorizontal, Trash2 } from "lucide-react";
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
import { getSalesHistory, deleteSale } from "@/app/reports/actions";
import { SaleDetailDialog } from "./sale-detail-dialog";
import { useAuth } from "@/context/auth-context";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "../ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { roundMoney } from "@/lib/money";
import { useDeepLink } from "@/hooks/use-deep-link";


export function SalesHistoryClient({ initialSales }: { initialSales: SaleHistoryRow[] }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [sales, setSales] = useState<SaleHistoryRow[]>(initialSales);
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [date, setDate] = useState<DateRange | undefined>({
    from: new Date(new Date().setDate(new Date().getDate() - 30)),
    to: new Date(),
  });
  const [selectedSale, setSelectedSale] = useState<SaleHistoryRow | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState<SaleHistoryRow | null>(null);
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // /reports/history?sale=<id>: open that sale (when it is in the loaded date range)
  useDeepLink("sale", (id) => {
    const s = sales.find((x) => x.id === id);
    if (s) {
      setSelectedSale(s);
      setIsDetailOpen(true);
    }
  });

  useEffect(() => {
    if (user) {
      const fetchSales = async () => {
        setIsLoading(true);
        const { sales: fetchedSales, error } = await getSalesHistory({ 
          dateFrom: date?.from, 
          dateTo: date?.to 
        });
        if (fetchedSales) setSales(fetchedSales);
        if (error) {
          toast({ variant: 'destructive', title: 'Error', description: error });
        }
        setIsLoading(false);
      };
      fetchSales();
    }
  }, [date, user, toast]);

  const filteredSales = useMemo(() => {
    return sales.filter(sale => {
      const search = searchTerm.toLowerCase();
      return (
        sale.receiptNo.toLowerCase().includes(search) ||
        sale.customer?.name?.toLowerCase().includes(search) ||
        sale.paymentType.toLowerCase().includes(search)
      );
    });
  }, [sales, searchTerm]);
  
  const handleViewDetails = (sale: SaleHistoryRow) => {
    setSelectedSale(sale);
    setIsDetailOpen(true);
  };
  
  const handleDeleteClick = (sale: SaleHistoryRow) => {
    setSaleToDelete(sale);
    setIsAlertOpen(true);
  };

  const handleConfirmDelete = async () => {
      if (!saleToDelete || !user) return;
      setIsDeleting(true);
      const result = await deleteSale(saleToDelete.id);
      setIsDeleting(false);
      if (result.success) {
          toast({ title: "Sale Deleted", description: `Sale #${saleToDelete.receiptNo} has been deleted.` });
          setSales(prev => prev.filter(s => s.id !== saleToDelete.id));
          setIsAlertOpen(false);
      } else {
          toast({ variant: 'destructive', title: 'Error', description: result.error });
      }
  }
  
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
    ]);

    const csv = [headers, ...rows].map(row => row.map(csvField).join(",")).join("\r\n");

    // The BOM is what makes Excel read the file as UTF-8; without it Arabic
    // names and the currency symbols arrive as mojibake.
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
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

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('history.title')}</CardTitle>
          <CardDescription>{t('history.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col md:flex-row justify-between items-center gap-4 mb-4">
            <div className="relative w-full md:w-1/3">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder={t('history.searchPlaceholder')}
                className="pl-9"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
                <Popover>
                    <PopoverTrigger asChild>
                    <Button
                        id="date"
                        variant={"outline"}
                        className={cn(
                        "w-[300px] justify-start text-left font-normal",
                        !date && "text-muted-foreground"
                        )}
                    >
                        <CalendarIcon className="mr-2 h-4 w-4" />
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
                    <PopoverContent className="w-auto p-0" align="end">
                    <Calendar
                        initialFocus
                        mode="range"
                        defaultMonth={date?.from}
                        selected={date}
                        onSelect={setDate}
                        numberOfMonths={2}
                    />
                    </PopoverContent>
                </Popover>
                 <Button variant="outline" size="icon" onClick={handleExportCSV} title={t('history.exportCsv')} aria-label={t('history.exportCsv')}>
                    <Download className="h-4 w-4" />
                </Button>
            </div>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('history.saleId')}</TableHead>
                <TableHead>{t('history.date')}</TableHead>
                <TableHead>{t('history.customer')}</TableHead>
                <TableHead>{t('history.cashier')}</TableHead>
                <TableHead>{t('history.paymentType')}</TableHead>
                <TableHead className="text-right">{t('history.total')}</TableHead>
                <TableHead className="w-[80px] text-right">{t("inventory.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSales.map((sale) => (
                <TableRow key={sale.id}>
                  <TableCell className="font-mono text-xs">#{sale.receiptNo}</TableCell>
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
                  <TableCell className="text-right font-medium">{formatCurrency(roundMoney(sale.totalAmount - sale.discount))}</TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 p-0">
                          <MoreHorizontal className="h-4 w-4"/>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => handleViewDetails(sale)}>
                          <Eye className="mr-2 h-4 w-4" />
                          View Details
                        </DropdownMenuItem>
                        {user?.role === 'ADMIN' && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              onClick={() => handleDeleteClick(sale)}
                              className="text-destructive focus:text-destructive focus:bg-destructive/10"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete Sale
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filteredSales.length === 0 && !isLoading && (
            <p className="text-center text-muted-foreground py-12">{t('history.noSales')}</p>
          )}
          {isLoading && (
             <p className="text-center text-muted-foreground py-12">{t('inventory.saving')}</p>
          )}
        </CardContent>
      </Card>
      
      <SaleDetailDialog 
          sale={selectedSale}
          isOpen={isDetailOpen}
          onOpenChange={setIsDetailOpen}
      />

       <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Are you sure you want to delete this sale?</AlertDialogTitle>
                    <AlertDialogDescription>
                        This will permanently delete sale #{saleToDelete?.receiptNo}. This action will restore product stock levels and reverse any customer balance changes. This cannot be undone.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleConfirmDelete} disabled={isDeleting} className="bg-destructive hover:bg-destructive/90">
                        {isDeleting ? t('inventory.saving') : t('inventory.delete')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    </div>
  );
}
