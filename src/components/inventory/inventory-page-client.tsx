
"use client";

import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import type { Product, Category } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PlusCircle, Folder, Search, Upload, Download, Trash2, AlertTriangle } from "lucide-react";
import { ProductTable } from "./product-table";
import { ProductSheet } from "./product-sheet";
import { useTranslation } from "@/hooks/use-translation";
import { useRouter } from "next/navigation";
import { useDeepLink } from "@/hooks/use-deep-link";
import { CountStockButton } from "@/components/inventory/count/count-stock-button";
import { useScannerWedge } from "@/hooks/use-scanner-wedge";
import { useShortcut } from "@/hooks/use-shortcuts";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious, PaginationEllipsis } from "@/components/ui/pagination";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { ImportDialog } from "./import-dialog";
import { DeleteProductAlert } from "./delete-product-alert";
import { getProductsForExport } from "@/app/inventory/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
import { exportRowsToCsv } from "@/app/inventory/product-csv";
import { countLowStock, getStockLevel } from "@/app/inventory/stock-level";
import { useToast } from "@/hooks/use-toast";

type SortOption = 'name-asc' | 'name-desc' | 'price-asc' | 'price-desc' | 'stock-asc' | 'stock-desc';

/** Narrows the table to products that need attention. */
type StockFilter = 'all' | 'low' | 'out' | 'no_cost' | 'negative';

/** No usable buy price: none known, or some units on the shelf have none. */
const hasNoCost = (p: ProductWithCategoryAndBarcodes) => (p.avgCost == null && p.lastCost == null) || p.unknownCostQty > 0;

const INITIAL_INFINITE_LOAD = 50;
const SUBSEQUENT_INFINITE_LOAD = 25;

export function InventoryPageClient({ initialProducts, categories }: { initialProducts: ProductWithCategoryAndBarcodes[], categories: Category[] }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { toast } = useToast();
  const ops = useCatalogOps();  const [isSheetOpen, setIsSheetOpen] = useState(false);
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
  // /inventory?filter=no_cost|negative (e.g. from the stats "profit incomplete" notice)
  useDeepLink("filter", (v) => {
    if (v === 'no_cost' || v === 'negative') setStockFilter(v);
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
    const filtered = initialProducts.filter(product => {
        const matchesCategory = filterCategory === 'all' || product.categoryId === filterCategory;
        const lowerCaseSearchTerm = searchTerm.toLowerCase();
        const matchesSearch = product.name.toLowerCase().includes(lowerCaseSearchTerm) || product.barcodes.some(b => b.code.toLowerCase().includes(lowerCaseSearchTerm));
        const matchesStock =
          stockFilter === 'all' ||
          (stockFilter === 'no_cost' ? hasNoCost(product) :
           stockFilter === 'negative' ? (product.owed > 0 || product.stock < 0) :
           getStockLevel(product) === stockFilter);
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
   * of the badge is to tell a shop what it has run low on before it is asked
   * for the item at the till.
   */
  const lowStockCount = useMemo(() => countLowStock(initialProducts), [initialProducts]);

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
        title: `Deleted ${result.count} products`,
        description: `Successfully removed selected products.`,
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
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <CardTitle>{t("inventory.title")}</CardTitle>
            <CardDescription>{t("inventory.description")}</CardDescription>
            <p className="mt-1 hidden text-xs text-muted-foreground md:block">{t("inventory.scan.hint")}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
            {selectedProductIds.length > 0 && (
              <Button variant="destructive" onClick={() => setIsMultiDeleteAlertOpen(true)}>
                <Trash2 className="me-2 h-4 w-4" />
                Delete ({selectedProductIds.length})
              </Button>
            )}
            <OnlineOnly inline>
            <Button variant="outline" onClick={() => setIsImportOpen(true)} className="justify-center">
              <Upload className="me-2 h-4 w-4" />
              Import
            </Button>
             <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="justify-center">
                    <Download className="me-2 h-4 w-4" />
                    Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={handleExportJSON}>Export as JSON</DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportCSV}>Export as CSV</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            </OnlineOnly>
            <Button variant="outline" onClick={() => router.push('/inventory/categories')} className="justify-center">
                <Folder className="me-2 h-4 w-4" />
                {t('inventory.manageCategories')}
            </Button>
            <CountStockButton />
            <Button onClick={handleAddProduct} className="justify-center">
              <PlusCircle className="me-2 h-4 w-4" />
              {t("inventory.addProduct")}
              <ShortcutHint id="products_new" tone="onPrimary" className="ms-2" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
            {lowStockCount > 0 && (
              /*
               * Doubles as the shortcut into the filter: the count is only
               * useful if it is one click away from the list it describes.
               */
              <button
                type="button"
                onClick={() => setStockFilter('low')}
                className="mb-4 flex w-full items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-start text-sm font-medium text-amber-700 transition-colors hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-400 md:w-auto"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{t('inventory.lowStockCount', { count: lowStockCount })}</span>
              </button>
            )}
            <div className="flex flex-col md:flex-row gap-4 mb-4">
                <div className="relative flex-grow">
                    <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input 
                        placeholder={t('inventory.searchPlaceholder')}
                        className="ps-9 w-full"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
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
                    <Select value={stockFilter} onValueChange={(value) => setStockFilter(value as StockFilter)}>
                        <SelectTrigger className="w-full sm:w-[190px]" aria-label={t('inventory.stockStatus')}>
                            <SelectValue placeholder={t('inventory.stockStatus')} />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">{t('inventory.stockLevel.all')}</SelectItem>
                            <SelectItem value="low">{t('inventory.stockLevel.low')}</SelectItem>
                            <SelectItem value="out">{t('inventory.stockLevel.out')}</SelectItem>
                            <SelectItem value="no_cost">{t('inventory.filters.noCost')}</SelectItem>
                            <SelectItem value="negative">{t('inventory.filters.oversold')}</SelectItem>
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
            </div>
          <ProductTable 
            products={paginatedProducts} 
            onEdit={handleEditProduct} 
            lastElementRef={lastElementRef}
            selectedProductIds={selectedProductIds}
            onSelectChange={handleSelectProduct}
            onSelectAll={handleSelectAll}
          />
          
           <div className="flex items-center justify-between mt-4 flex-wrap gap-4">
                <div className="text-sm text-muted-foreground">
                    Showing {paginatedProducts.length} of {filteredAndSortedProducts.length} products.
                </div>
                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="text-sm">Rows per page:</span>
                        <Select value={String(itemsPerPage)} onValueChange={handleItemsPerPageChange}>
                            <SelectTrigger className="w-[80px]">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="10">10</SelectItem>
                                <SelectItem value="25">25</SelectItem>
                                <SelectItem value="50">50</SelectItem>
                                <SelectItem value="all">All</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {itemsPerPage !== 'all' && totalPages > 1 && (
                        <Pagination>
                            <PaginationContent>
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
        </CardContent>
      </Card>
      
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
