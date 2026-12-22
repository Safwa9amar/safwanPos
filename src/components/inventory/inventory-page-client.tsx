
"use client";

import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import type { Product, Category } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PlusCircle, Folder, Search, Upload, Download, Trash2, MoreHorizontal, Boxes } from "lucide-react";
import { ProductTable } from "./product-table";
import { ProductSheet } from "./product-sheet";
import { useTranslation } from "@/hooks/use-translation";
import { useRouter } from "next/navigation";
import { useDeepLink } from "@/hooks/use-deep-link";
import { usePermission } from "@/hooks/use-permission";
import { useIsOffline } from "@/hooks/use-is-offline";
import { CountStockButton } from "@/components/inventory/count/count-stock-button";
import { useScannerWedge } from "@/hooks/use-scanner-wedge";
import { useShortcut } from "@/hooks/use-shortcuts";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious, PaginationEllipsis } from "@/components/ui/pagination";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { ImportDialog } from "./import-dialog";
import { DeleteProductAlert } from "./delete-product-alert";
import { getProductsForExport } from "@/app/inventory/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
import { exportRowsToCsv } from "@/app/inventory/product-csv";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { smartMatches } from "@/lib/smart-find";
import { matchesFilter, overviewCounts, type ProductFilter } from "@/lib/inventory-overview";
import { AnimatedNumber, formatCount } from "@/components/ui/animated-number";

type SortOption = 'name-asc' | 'name-desc' | 'price-asc' | 'price-desc' | 'stock-asc' | 'stock-desc';

/** Narrows the table to products that need attention (the tiles and the chips share it). */
type StockFilter = ProductFilter;

const Stat = ({ label, value, dot, tone, onClick, active }: { label: string; value: React.ReactNode; dot: string; tone?: string; onClick?: () => void; active?: boolean }) => {
  const body = (
    <>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
        {label}
      </div>
      <div className={cn("mt-1 whitespace-nowrap text-2xl font-extrabold tabular-nums", tone)}>{value}</div>
    </>
  );
  const cls = "min-w-0 rounded-2xl border bg-card p-4 text-start";
  return onClick ? (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn(cls, "card-hover hover:border-foreground/30", active && "border-foreground")}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
};

const INITIAL_INFINITE_LOAD = 50;
const SUBSEQUENT_INFINITE_LOAD = 25;

export function InventoryPageClient({ initialProducts, categories, showCost }: { initialProducts: ProductWithCategoryAndBarcodes[], categories: Category[], showCost: boolean }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const { toast } = useToast();
  const ops = useCatalogOps();
  // Bundles are built from products, so they can be started from here (same rule as /packs).
  // Packs live on blink-server (no offline queue): offline the button waits for the connection.
  const canManagePacks = usePermission("online_manage");
  const offline = useIsOffline();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithCategoryAndBarcodes | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('name-asc');
  
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [isMultiDeleteAlertOpen, setIsMultiDeleteAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(10);
  const [visibleCount, setVisibleCount] = useState(INITIAL_INFINITE_LOAD);
  
  const [isImportOpen, setIsImportOpen] = useState(false);
  const observer = useRef<IntersectionObserver>();
  
  const lastElementRef = useCallback((node: HTMLElement | null) => {
    if (itemsPerPage !== 'all') return;
    if (observer.current) observer.current.disconnect();
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        setVisibleCount(prev => prev + SUBSEQUENT_INFINITE_LOAD);
      }
    });
    if (node) observer.current.observe(node);
  }, [itemsPerPage]);


  // A barcode scanned on this page for a new product (`n` makes a repeat scan count).
  const [scan, setScan] = useState<{ code: string; n: number } | null>(null);
  const scanCount = useRef(0);

  const handleAddProduct = () => {
    setEditingProduct(null);
    setScan(null);
    setIsSheetOpen(true);
  };

  // Settings > Keyboard shortcuts: add a product without the mouse.
  useShortcut("products_new", () => {
    if (!isSheetOpen) handleAddProduct();
  });

  // Like the till: scan a barcode at any time on this page. A product of the store opens for editing;
  // an unknown barcode opens "add product" with the barcode in place (it is then looked up in the Blink Library).
  useScannerWedge((code) => {
    const mine = initialProducts.find((p) => p.barcodes?.some((b) => b.code === code));
    if (mine) {
      toast({ title: t("inventory.scan.found", { name: mine.name }) });
      setScan(null);
      setEditingProduct(mine);
    } else {
      setEditingProduct(null);
      setScan({ code, n: ++scanCount.current });
    }
    setIsSheetOpen(true);
  });

  const handleEditProduct = (product: ProductWithCategoryAndBarcodes) => {
    setEditingProduct(product);
    setIsSheetOpen(true);
  };
  
  // Search palette "Add product" (/inventory?new=1)
  useDeepLink("new", () => handleAddProduct());
  // /inventory?filter=no_cost|negative (e.g. from the stats "profit incomplete" notice): "negative" is the
  // "out or negative" chip; "no_cost" needs the cost roles (a cashier has no costs on this PC).
  useDeepLink("filter", (v) => {
    if (v === 'no_cost' && showCost) setStockFilter('no_cost');
    else if (v === 'negative') setStockFilter('out');
  });
  // /inventory?product=<id>: open that product's edit sheet
  useDeepLink("product", (id) => {
    const p = initialProducts.find((x) => x.id === id);
    if (p) handleEditProduct(p);
  });

  // After a stock change the list refreshes: keep the open sheet's snapshot (updatedAt, costs) current.
  useEffect(() => {
    setEditingProduct((prev) => (prev ? (initialProducts.find((p) => p.id === prev.id) ?? prev) : prev));
  }, [initialProducts]);

  const onSheetClose = () => {
    setScan(null);
    setEditingProduct(null);
    setIsSheetOpen(false);
  }

  const filteredAndSortedProducts = useMemo(() => {
    const now = new Date();
    const filtered = initialProducts.filter(product => {
        const matchesCategory = filterCategory === 'all' || product.categoryId === filterCategory;
        // Like the till: any word order, accents and Arabic letter variants ignored, one typo forgiven.
        const matchesSearch = smartMatches(searchTerm, { name: product.name, barcodes: product.barcodes.map(b => b.code), also: [product.category?.name] });
        const matchesStock = matchesFilter(product, stockFilter, now);
        return matchesCategory && matchesSearch && matchesStock;
    });

    return filtered.sort((a, b) => {
        switch (sortBy) {
            case 'name-asc':
                return a.name.localeCompare(b.name);
            case 'name-desc':
                return b.name.localeCompare(a.name);
            case 'price-asc':
                return a.price - b.price;
            case 'price-desc':
                return b.price - a.price;
            case 'stock-asc':
                return a.stock - b.stock;
            case 'stock-desc':
                return b.stock - a.stock;
            default:
                return 0;
        }
    });

  }, [initialProducts, searchTerm, filterCategory, stockFilter, sortBy]);

  /**
   * Counted over the whole catalogue, not the current page or filter: the point
   * of the tiles is to tell a shop what it has run low on before it is asked
   * for the item at the till.
   */
  const counts = useMemo(() => overviewCounts(initialProducts), [initialProducts]);

  const chips: { id: StockFilter; label: string }[] = [
    { id: 'all', label: t('inventory.r.chip.all') },
    { id: 'low', label: t('inventory.r.chip.low') },
    { id: 'out', label: t('inventory.r.chip.out') },
    ...(showCost ? [{ id: 'no_cost' as const, label: t('inventory.r.chip.noCost') }] : []),
    { id: 'expiring', label: t('inventory.r.chip.expiring') },
    { id: 'off_blink', label: t('inventory.r.chip.offBlink') },
  ];

  // Reset to first page whenever filters change
  useEffect(() => {
    setCurrentPage(1);
    setVisibleCount(INITIAL_INFINITE_LOAD);
    setSelectedProductIds([]); // Clear selection on filter change
  }, [searchTerm, filterCategory, stockFilter, sortBy, itemsPerPage]);

  const paginatedProducts = useMemo(() => {
    if (itemsPerPage === 'all') {
      return filteredAndSortedProducts.slice(0, visibleCount);
    }
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return filteredAndSortedProducts.slice(startIndex, endIndex);
  }, [filteredAndSortedProducts, currentPage, itemsPerPage, visibleCount]);
  
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredAndSortedProducts.length / itemsPerPage);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  }
  
  const handleItemsPerPageChange = (value: string) => {
      setItemsPerPage(value === 'all' ? 'all' : Number(value));
  }
  
  const downloadFile = (data: string, fileName: string, fileType: string) => {
    const blob = new Blob([data], { type: fileType });
    const a = document.createElement("a");
    a.download = fileName;
    a.href = window.URL.createObjectURL(blob);
    const clickEvt = new MouseEvent("click", {
      view: window,
      bubbles: true,
      cancelable: true,
    });
    a.dispatchEvent(clickEvt);
    a.remove();
  };
  
  /*
   * Both exports emit the same flattened row that the importer accepts, so a
   * file can be exported, edited in a spreadsheet and imported straight back.
   * They used to dump raw product rows, whose `barcode` and `costPrice` live on
   * related tables and so came out blank — and a blank barcode is exactly what
   * the importer rejects.
   */

  /*
   * The export is built on the server.
   *
   * Cost prices are not in the product payload this page receives — they must
   * not be, because the same query feeds the point-of-sale screen that every
   * cashier uses. The ids currently on screen are sent across so the file
   * honours the active filter and sort.
   */
  const [isExporting, setIsExporting] = useState(false);

  const buildExportRows = async () => {
    const result = await getProductsForExport(
      filteredAndSortedProducts.map((product) => product.id)
    );
    if ("error" in result || !result.rows) {
      toast({
        variant: "destructive",
        title: t("inventory.exportFailed"),
        description: "error" in result ? result.error : undefined,
      });
      return null;
    }
    return result.rows;
  };

  const handleExportJSON = async () => {
    setIsExporting(true);
    try {
      const rows = await buildExportRows();
      if (rows) downloadFile(JSON.stringify(rows, null, 2), "products.json", "application/json");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCSV = async () => {
    setIsExporting(true);
    try {
      const rows = await buildExportRows();
      if (rows) downloadFile(exportRowsToCsv(rows), "products.csv", "text/csv");
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectProduct = (productId: string, checked: boolean) => {
    setSelectedProductIds(prev =>
      checked ? [...prev, productId] : prev.filter(id => id !== productId)
    );
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedProductIds(paginatedProducts.map(p => p.id));
    } else {
      setSelectedProductIds([]);
    }
  };
  
  const handleConfirmMultiDelete = async () => {
    if (selectedProductIds.length === 0) return;
    setIsDeleting(true);
    const result = ops ? await ops.deleteProducts(selectedProductIds) : ({ success: false, code: "forbidden" } as const);
    setIsDeleting(false);

    if (result.success) {
      toast({
        title: t("inventory.r.deletedMany", { count: result.count }),
        description: t("inventory.r.deletedManyDesc"),
      });
      setSelectedProductIds([]);
    } else {
       toast({
        variant: "destructive",
        title: t("inventory.deleteFailed"),
        description: saveFailure(result, t as never).message,
      });
    }
    setIsMultiDeleteAlertOpen(false);
  }

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-headline text-2xl font-extrabold">{t("inventory.title")}</h1>
          <p className="text-muted-foreground">
            {t("inventory.r.count", { count: initialProducts.length })}
            <span className="hidden md:inline"> · {t("inventory.scan.hint")}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedProductIds.length > 0 && (
            <Button variant="destructive" onClick={() => setIsMultiDeleteAlertOpen(true)}>
              <Trash2 className="me-2 h-4 w-4" />
              {t("inventory.r.deleteSelected", { count: selectedProductIds.length })}
            </Button>
          )}
          <OnlineOnly inline>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <MoreHorizontal className="me-2 h-4 w-4" />
                  {t("inventory.r.more")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setIsImportOpen(true)}>
                  <Upload className="me-2 h-4 w-4" />
                  {t("inventory.r.import")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={isExporting} onClick={handleExportJSON}>
                  <Download className="me-2 h-4 w-4" />
                  {t("inventory.r.exportJson")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isExporting} onClick={handleExportCSV}>
                  <Download className="me-2 h-4 w-4" />
                  {t("inventory.r.exportCsv")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </OnlineOnly>
          <Button variant="outline" onClick={() => router.push('/inventory/categories')}>
            <Folder className="me-2 h-4 w-4" />
            {t('inventory.manageCategories')}
          </Button>
          {canManagePacks && (
            <Button variant="outline" onClick={() => router.push('/packs?new=1')} disabled={offline || initialProducts.length === 0}>
              <Boxes className="me-2 h-4 w-4" />
              {t('packs.create_bundle')}
            </Button>
          )}
          <CountStockButton />
          <Button onClick={handleAddProduct}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("inventory.addProduct")}
            <ShortcutHint id="products_new" tone="onPrimary" className="ms-2" />
          </Button>
        </div>
      </div>

      <div className={cn("stagger stagger-scale grid grid-cols-2 gap-3", showCost ? "lg:grid-cols-5" : "lg:grid-cols-3")}>
        <Stat dot="bg-blue-600" label={t("inventory.r.tile.all")} value={<AnimatedNumber value={counts.all} format={formatCount} duration={350} countUp />} onClick={() => setStockFilter('all')} active={stockFilter === 'all'} />
        <Stat dot="bg-amber-500" label={t("inventory.r.tile.low")} value={<AnimatedNumber value={counts.low} format={formatCount} duration={350} countUp />} tone="text-amber-600 dark:text-amber-400" onClick={() => setStockFilter('low')} active={stockFilter === 'low'} />
        <Stat dot="bg-destructive" label={t("inventory.r.tile.out")} value={<AnimatedNumber value={counts.out} format={formatCount} duration={350} countUp />} tone="text-destructive" onClick={() => setStockFilter('out')} active={stockFilter === 'out'} />
        {showCost && <Stat dot="bg-muted-foreground" label={t("inventory.r.tile.noCost")} value={<AnimatedNumber value={counts.no_cost} format={formatCount} duration={350} countUp />} onClick={() => setStockFilter('no_cost')} active={stockFilter === 'no_cost'} />}
        {showCost && <Stat dot="bg-emerald-600" label={t("inventory.r.tile.value")} value={<AnimatedNumber value={counts.stockValue} format={formatCurrency} duration={350} countUp />} />}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('inventory.searchPlaceholder')}
            className="border-transparent bg-muted/60 ps-9"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <Select value={filterCategory} onValueChange={setFilterCategory}>
          <SelectTrigger className="w-full sm:w-[180px]">
            <SelectValue placeholder={t('inventory.filterByCategory')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('inventory.allCategories')}</SelectItem>
            <SelectItem value="__none__">{t('inventory.noCategory')}</SelectItem>
            {categories.map(cat => (
              <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={(value) => setSortBy(value as SortOption)}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder={t('inventory.sortBy')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name-asc">{t('inventory.sort.nameAsc')}</SelectItem>
            <SelectItem value="name-desc">{t('inventory.sort.nameDesc')}</SelectItem>
            <SelectItem value="price-asc">{t('inventory.sort.priceAsc')}</SelectItem>
            <SelectItem value="price-desc">{t('inventory.sort.priceDesc')}</SelectItem>
            <SelectItem value="stock-asc">{t('inventory.sort.stockAsc')}</SelectItem>
            <SelectItem value="stock-desc">{t('inventory.sort.stockDesc')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={stockFilter === chip.id}
            onClick={() => setStockFilter(chip.id)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted",
              stockFilter === chip.id && "border-foreground bg-foreground text-background hover:bg-foreground"
            )}
          >
            {chip.label} <span className="ms-1 tabular-nums opacity-70">{counts[chip.id]}</span>
          </button>
        ))}
      </div>

      <div>
          <ProductTable 
            products={paginatedProducts} 
            onEdit={handleEditProduct} 
            lastElementRef={lastElementRef}
            selectedProductIds={selectedProductIds}
            onSelectChange={handleSelectProduct}
            onSelectAll={handleSelectAll}
            showCost={showCost}
          />
          
           <div className="flex items-center justify-between mt-4 flex-wrap gap-4">
                <div className="text-sm text-muted-foreground">
                    {t("inventory.r.showing", { shown: paginatedProducts.length, total: filteredAndSortedProducts.length })}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex items-center gap-2">
                        <span className="text-sm">{t("inventory.r.rowsPerPage")}</span>
                        <Select value={String(itemsPerPage)} onValueChange={handleItemsPerPageChange}>
                            <SelectTrigger className="w-[80px]">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="10">10</SelectItem>
                                <SelectItem value="25">25</SelectItem>
                                <SelectItem value="50">50</SelectItem>
                                <SelectItem value="all">{t("inventory.r.all")}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {itemsPerPage !== 'all' && totalPages > 1 && (
                        <Pagination className="mx-0 w-auto">
                            <PaginationContent className="flex-wrap">
                                <PaginationItem>
                                    <PaginationPrevious href="#" onClick={(e) => {e.preventDefault(); handlePageChange(currentPage - 1)}} className={currentPage === 1 ? 'pointer-events-none opacity-50' : ''} />
                                </PaginationItem>
                                
                                {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                                    <PaginationItem key={page}>
                                        <PaginationLink href="#" onClick={(e) => {e.preventDefault(); handlePageChange(page)}} isActive={page === currentPage}>
                                            {page}
                                        </PaginationLink>
                                    </PaginationItem>
                                ))}

                                <PaginationItem>
                                    <PaginationNext href="#" onClick={(e) => {e.preventDefault(); handlePageChange(currentPage + 1)}} className={currentPage === totalPages ? 'pointer-events-none opacity-50' : ''} />
                                </PaginationItem>
                            </PaginationContent>
                        </Pagination>
                    )}
                </div>
           </div>
      </div>
      
      <ImportDialog isOpen={isImportOpen} onOpenChange={setIsImportOpen} />

      <ProductSheet
        isOpen={isSheetOpen}
        onOpenChange={onSheetClose}
        product={editingProduct}
        categories={categories}
        scan={scan}
      />
      
      <DeleteProductAlert
        isOpen={isMultiDeleteAlertOpen}
        onOpenChange={setIsMultiDeleteAlertOpen}
        onConfirm={handleConfirmMultiDelete}
        isDeleting={isDeleting}
        itemCount={selectedProductIds.length}
      />

    </div>
  );
}
