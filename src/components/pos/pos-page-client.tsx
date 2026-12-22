
"use client";

import { trackFeature } from "@/lib/usage";
import { usePermission } from "@/hooks/use-permission";
import { ShortcutHint, useShortcutText } from "@/components/shell/shortcut-hint";
import { useShortcut } from "@/hooks/use-shortcuts";
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { unitsInCarts } from '@/lib/cart-math';
import { roundMoney } from '@/lib/money';
import { smartFind, smartMatches, type Findable } from '@/lib/smart-find';
import { cn } from '@/lib/utils';
import { DEFAULT_LIBRARY_KEY } from '@/lib/offline/stores-snapshots';
import { useMultiCart } from '@/hooks/use-multi-cart';
import type { Product } from "@/types";
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { CartSummary } from './cart-summary';
import { CompleteSaleDialog } from './complete-sale-dialog';
import { Receipt } from './receipt';
import { SaleDoneFlash } from './sale-done-flash';
import { shakeEl } from '@/lib/motion-fx';
import { DatabaseZap, Loader2, Scan, PackageSearch, Search, X, PlusCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { basketTextWithout, parseQuickBasket, preferPlainSearch, quickSellQuantity, quickSellTarget } from '@/lib/quick-sell';
import { basketMatches, parseSellParam, planEnter, planTab } from '@/lib/quick-basket';
import { steppedQuantity, targetLine, touchedKey } from '@/lib/cart-step';
import { looksLikeScan } from '@/lib/scanner-wedge';
import { Sale, ProductWithCategory } from '@/types';
import { ProductGrid } from './product-grid';
import { PackGrid } from './pack-grid';
import type { SellablePack } from '@/lib/blink/types/sales';
import { ScrollArea } from '../ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { WeightInputDialog } from './weight-input-dialog';
import { useAuth } from '@/context/auth-context';
import { useDeepLink } from '@/hooks/use-deep-link';
import { useSync } from '@/context/sync-context';
import { useMoneyWrites } from '@/hooks/use-money-writes';
import { useTillData } from '@/hooks/use-till-data';
import { recordSale } from '@/lib/offline/record-sale';
import { repriceCart } from '@/lib/reprice-cart';
import { cartonOf, lineKey } from '@/lib/carton';
import { anyPriceLevels, type PriceLevel } from '@/lib/price-levels';
import { PriceLevelSwitch } from './price-level-switch';
import { FavoritesRow } from './favorites-row';
import { useSaveTillSettings, useTillSettings } from '@/hooks/use-till-settings';
import { decodeScaleBarcode, resolveScaleBarcode } from '@/lib/scale-barcode';
import { MAX_FAVORITES, toggleFavorite } from '@/lib/till-settings';
import { useCurrency } from '@/hooks/use-currency';
import { TillSalesSheet } from './till-sales-sheet';
import { CashDrawerChip } from './cash-drawer-chip';
import { useCashDrawer } from '@/hooks/use-cash-drawer';
import { useCustomerDisplayPublisher } from '@/hooks/use-customer-display';
import { OpenDisplayButton } from '@/components/display/open-display-button';
import { useMediaQuery } from '@/hooks/use-media-query';
import { MobileCartBar } from './mobile-cart-bar';
import { CameraScanButton } from './camera-scan-dialog';
import { useCanFilm } from '@/hooks/use-can-film';
import { paidMessageOf } from '@/lib/customer-display';
import { OfflineBlockedScreen } from '@/components/sync/offline-blocked-screen';
import { useRescue } from '@/hooks/use-rescue';
import { isOfflineBlocked } from '@/lib/offline/offline-blocked';

/** A catalogue product as the POS page receives it, with its barcodes. */
type PosProduct = ProductWithCategory & { barcodes?: { code: string }[] };

/** Below `md`: a phone. */
const PHONE_QUERY = '(max-width: 767px)';

export function PosPageClient() {
  const till = useTillData();
  const { db, state: syncState, syncNow, offline, trySync, trying, stillOffline } = useSync();
  const writes = useMoneyWrites();
  const rescue = useRescue();
  const initialProducts: PosProduct[] = till.products;
  const { categories, customers, packs } = till;
  const { user } = useAuth();
  const cart = useMultiCart();
  // The customer display (a second window facing the customer) follows the cart on screen.
  const display = useCustomerDisplayPublisher({
    storeId: user?.storeId ?? "", storeName: user?.store.name ?? "", logo: user?.store.logo ?? null,
    cart: cart.activeCart.items, enabled: !!user,
  });
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const { t } = useTranslation("translation");
  const tillSettings = useTillSettings();
  const drawer = useCashDrawer();
  const saveTillSettings = useSaveTillSettings();
  const [barcode, setBarcode] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [lastSale, setLastSale] = useState<Sale | null>(null);
  const [lastOldDebt, setLastOldDebt] = useState<{ paid: number; newBalance: number } | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  // The "sale recorded" moment: set by the pay dialog after the sale is saved, cleared when it has played.
  // Raised by the quick-sell deep link to open the payment dialog.
  const [payRequest, setPayRequest] = useState(0);
  // `lg` and up: products and cart side by side. Below: the cart lives in a bar at the bottom of the screen (MobileCartBar).
  const wide = useMediaQuery('(min-width: 1024px)');
  // A phone (below `md`): a simpler till without the customer display, this till's sales, favourites and the category filter.
  const phone = useMediaQuery(PHONE_QUERY, false);
  // A phone or tablet that can film: a camera scan button in the scan row.
  const canFilm = useCanFilm();
  const [saleDone, setSaleDone] = useState<{ id: number; change: number } | null>(null);
  const clearSaleDone = useCallback(() => setSaleDone(null), []);
  const handleSaleRecorded = useCallback((change: number) => setSaleDone((prev) => ({ id: (prev?.id ?? 0) + 1, change })), []);
  // Nothing found for a scan or a search: the box shakes.
  const shakeScan = useCallback(() => shakeEl(barcodeInputRef.current), []);
  
  const [isWeightModalOpen, setIsWeightModalOpen] = useState(false);
  const [selectedProductForWeight, setSelectedProductForWeight] = useState<Product | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [view, setView] = useState<'products' | 'packs'>('products');

  // Back to the scan box after each action, for the next scan. Not on a phone: focusing would open the on-screen
  // keyboard over the till after every tap.
  const focusBarcode = useCallback(() => {
    if (window.matchMedia(PHONE_QUERY).matches) return;
    setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 0);
  }, []);
  useEffect(() => {
    if (!window.matchMedia(PHONE_QUERY).matches) barcodeInputRef.current?.focus();
  }, []);

  /**
   * Barcode lookup table built from the catalogue already in memory.
   *
   * Most scans resolve here with no network round-trip at all; the API is only
   * consulted for a code this page has not been given (a product added from
   * another terminal since the page loaded).
   */
  const productsByBarcode = useMemo(() => {
    const index = new Map<string, PosProduct>();
    for (const product of initialProducts) {
      for (const entry of product.barcodes ?? []) {
        if (entry?.code) index.set(entry.code, product);
      }
    }
    return index;
  }, [initialProducts]);

  /** Carton codes: scanning one sells a whole carton of that product. */
  const productsByPackBarcode = useMemo(() => {
    const index = new Map<string, PosProduct>();
    for (const product of initialProducts) {
      if (!cartonOf(product)) continue;
      for (const code of product.packBarcodes ?? []) if (code) index.set(code, product);
    }
    return index;
  }, [initialProducts]);
  /** The price-level switch shows only when some product of this till has a level 2 / 3 price. */
  const hasLevels = useMemo(() => anyPriceLevels(initialProducts), [initialProducts]);
  const productsById = useMemo(() => new Map(initialProducts.map((p) => [p.id, p])), [initialProducts]);
  const activeLevel: PriceLevel = cart.activeCart.level ?? 1;
  const changeLevel = useCallback((level: PriceLevel) => cart.setLevel(level, (id) => productsById.get(id)), [cart, productsById]);

  // Other names of the same products, from the Blink Library list saved on this PC (when there is one):
  // a product kept under its Arabic name is then also found by its French or English name, and the reverse.
  const libraryRow = useLiveQuery(async () => (db ? ((await db.snapshots.get(DEFAULT_LIBRARY_KEY)) ?? null) : null), [db]);
  const libraryNames = useMemo(() => {
    const byCode = new Map<string, string[]>();
    const list = (libraryRow?.data as { products?: { barcode?: string | null; name_en?: string; name_fr?: string; name_ar?: string; brand?: string }[] } | undefined)?.products;
    for (const l of list ?? []) if (l.barcode) byCode.set(String(l.barcode), [l.name_en, l.name_fr, l.name_ar, l.brand].filter((v): v is string => !!v));
    return byCode;
  }, [libraryRow]);
  /** What the scan box and the grid search look at for one product. */
  const describe = useCallback(
    (product: PosProduct): Findable => {
      const barcodes = (product.barcodes ?? []).map((b) => b.code).filter(Boolean);
      return {
        name: product.name,
        barcodes,
        also: [product.category?.name, (product as { brand?: string | null }).brand, ...barcodes.flatMap((code) => libraryNames.get(code) ?? [])],
      };
    },
    [libraryNames]
  );
  // What the carts already hold of each product: the tiles show the stock that is left.
  const inCarts = useMemo(() => unitsInCarts(cart.carts), [cart.carts]);
  // Pictures for the thumbnails of the phone's mini-cart (cart lines carry no picture).
  const imageById = useMemo(() => new Map(initialProducts.flatMap((p) => (p.image ? [[p.id, p.image] as const] : []))), [initialProducts]);

  // `3 * cannete` in the scan box: 3 of the best match (the term is searched, not the whole text).
  // `3 * coca + 10 chips` / `3 coca 0.5 lentil`: the item being typed is the last one. `7 up` stays a plain search when a product is so named.
  const basket = useMemo(() => {
    const b = parseQuickBasket(barcode);
    return b && !preferPlainSearch(barcode, initialProducts, describe) ? b : null;
  }, [barcode, initialProducts, describe]);
  // The products as the basket helpers see them (searchable fields + id + unit), each with its till product.
  const findables = useMemo(() => initialProducts.map((p) => ({ ...describe(p), id: p.id, unit: p.unit, product: p })), [initialProducts, describe]);
  const lastKeyAt = useRef(0);
  // The list under the scan box while a name (or part of a barcode) is typed.
  // A basket lists the matches of EVERY typed item, in typed order (6 for one item, 3 each for several).
  const suggestions = useMemo<{ product: (typeof initialProducts)[number]; itemIndex: number; typed: string; quantity?: number }[]>(() => {
    if (barcode.trim().length < 2) return [];
    if (basket) return basketMatches(basket, findables, 6, 3).map((m) => ({ product: m.product.product, itemIndex: m.index, typed: m.item.raw, quantity: m.quantity }));
    return smartFind(initialProducts, barcode, describe, 6).map((product) => ({ product, itemIndex: 0, typed: '' }));
  }, [initialProducts, barcode, basket, findables, describe]);
  const [pick, setPick] = useState(0);
  const pickedIndex = Math.min(pick, Math.max(suggestions.length - 1, 0));
  // The highlighted row of a basket: which typed item, which product.
  const pickedRow = suggestions[pickedIndex];
  const basketPick = useMemo(() => (basket && pickedRow ? { index: pickedRow.itemIndex, productId: pickedRow.product.id } : null), [basket, pickedRow]);
  const manyItems = !!basket && basket.items.length > 1;


  const acceptProduct = useCallback((product: Product, quantity?: number) => {
    if (quantity !== undefined) {
      // The quantity was typed: no weight dialog, decimals accepted.
      cart.addItem(product, quantity);
      focusBarcode();
    } else if (isWeightedUnit(product.unit)) {
      setSelectedProductForWeight(product);
      setIsWeightModalOpen(true);
    } else {
      cart.addItem(product);
      focusBarcode();
    }
  }, [cart, focusBarcode]);

  // Favourites: pinned by the owner / manager, shared by every till of the store (`pos_settings.till_favorites`).
  const canPin = usePermission('settings');
  const canSell = usePermission('till_sell');
  const canDrawer = usePermission('cash_drawer');
  const favoriteIds = useMemo(() => new Set(tillSettings.favorites), [tillSettings.favorites]);
  const favoriteProducts = useMemo(() => {
    const byId = new Map(initialProducts.map((p) => [p.id, p]));
    return tillSettings.favorites.flatMap((id) => { const p = byId.get(id); return p ? [p] : []; });
  }, [initialProducts, tillSettings.favorites]);
  const handleTogglePin = useCallback(async (product: Product) => {
    const next = toggleFavorite(tillSettings.favorites, product.id);
    if (next.full) {
      toast({ variant: 'destructive', sound: 'warning', title: t('pos.favorites.full', { max: MAX_FAVORITES }) });
      return;
    }
    const result = await saveTillSettings({ favorites: next.favorites });
    if (result.status === 'failed') toast({ variant: 'destructive', title: t('pos.favorites.saveFailed'), description: result.error || t('errors.unknown') });
    else if (result.status === 'queued') toast({ title: t('pos.favorites.savedOffline') });
  }, [tillSettings.favorites, saveTillSettings, toast, t]);

  /** `fromCamera`: a code read by the camera scanner. It is only a barcode: the scan box is left alone, and no name search. */
  const handleBarcodeScan = useCallback(async (fromCamera?: string) => {
    const scanned = (fromCamera ?? barcode).trim();
    if (!scanned || !user) return;

    // Clear immediately so the next scan in a burst starts on an empty field.
    // The input is never disabled: a hardware scanner emits a whole barcode as
    // a keystroke burst, and disabling the field mid-burst silently swallowed
    // the leading characters of the following scan.
    if (fromCamera === undefined) setBarcode('');

    // The code printed on a carton: one carton of that product, as a line of its own.
    const cartonOwner = productsByPackBarcode.get(scanned);
    if (cartonOwner) {
      trackFeature('carton.add');
      cart.addCarton(cartonOwner);
      focusBarcode();
      return;
    }

    // A shop scale's label (EAN-13: prefix, item code, weight or price): the product and the amount are in the code.
    const scale = decodeScaleBarcode(scanned, tillSettings);
    if (scale) {
      const match = resolveScaleBarcode(scale, initialProducts);
      if (match) {
        cart.addItem(match.product, match.quantity, match.manual ? { price: match.price, manual: match.manual } : undefined);
        toast({
          title: t('pos.scale.added', { name: match.product.name }),
          description: scale.kind === 'price' ? formatCurrency(match.lineTotal) : `${match.quantity} ${match.product.unit}`,
        });
        focusBarcode();
        return;
      }
    }

    const known = productsByBarcode.get(scanned);
    if (known) {
      trackFeature('till.scan');
      acceptProduct(known);
      return;
    }

    // `3 * coca + 10 chips`: every typed item (best match; the highlighted one for the last) goes into the current cart. The cashier is
    // building a basket, so no payment dialog here. Items with no match stay in the box and are named.
    if (basket && fromCamera === undefined) {
      const plan = planEnter(basket, findables, basketPick);
      if (plan.added.length > 0) trackFeature('quick_sell.box');
      if (plan.added.length > 0) cart.addItems(plan.added.map((a) => ({ product: a.product.product, quantity: a.quantity })));
      if (plan.missing.length > 0) {
        setBarcode(plan.rest);
        toast({ variant: "destructive", sound: "warning", title: t('pos.scanError'), description: t('pos.quickBasketMissing', { terms: plan.missing.join(', ') }) });
        shakeScan();
      }
      setPick(0);
      focusBarcode();
      return;
    }

    // Not a barcode of the store: a name, a brand or part of a barcode. The highlighted result is added.
    const found = fromCamera === undefined ? smartFind(initialProducts, scanned, describe, 6) : [];
    if (found.length > 0) {
      acceptProduct(found[Math.min(pick, found.length - 1)]);
      setPick(0);
      return;
    }

    if (syncState.connectivity !== 'online') {
      toast({ variant: "destructive", sound: "warning", title: t('pos.scanError'), description: t('pos.productNotFoundOffline') });
      shakeScan();
      focusBarcode();
      return;
    }

    setIsSearching(true);
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(scanned)}`);
      if (!response.ok) {
        throw new Error(t('pos.productNotFound'));
      }
      acceptProduct(await response.json() as Product);
      // The product exists on the server but not here yet: fetch the changes now.
      syncNow();
    } catch {
      toast({
        variant: "destructive",
        sound: "warning",
        title: t('pos.scanError'),
        description: t('pos.productNotFound'),
      });
      shakeScan();
      focusBarcode();
    } finally {
      setIsSearching(false);
    }
  }, [barcode, user, productsByBarcode, productsByPackBarcode, acceptProduct, toast, t, focusBarcode, shakeScan, syncState.connectivity, syncNow, initialProducts, describe, pick, basket, findables, basketPick, tillSettings, cart, formatCurrency]);

  const handleAddToCart = (product: Product) => {
    if (!isWeightedUnit(product.unit)) {
        cart.addItem(product);
        focusBarcode();
    } else {
        setSelectedProductForWeight(product);
        setIsWeightModalOpen(true);
    }
  };

  /** The carton button of a product tile: one carton, its own line. */
  const handleAddCarton = (product: Product) => {
    trackFeature('carton.add');
    cart.addCarton(product);
    focusBarcode();
  };

  const handleWeightSubmit = (product: Product, weight: number) => {
    cart.addItem(product, weight);
    setIsWeightModalOpen(false);
    setSelectedProductForWeight(null);
    focusBarcode();
  };

  const onWeightModalClose = (isOpen: boolean) => {
    setIsWeightModalOpen(isOpen);
    if (!isOpen) {
      focusBarcode();
    }
  }


  /** Records the sale. `print`: show the receipt and print it; otherwise go straight back to selling. Resolves `true` once the sale is saved. */
  const handleCompleteSale = async (paymentType: "CASH" | "CARD" | "CREDIT", customerId?: string, amountPaid?: number, discount?: number, dueDate?: string, print = true, oldDebtPaid = 0): Promise<boolean | unknown> => {
    if (!user) return toast({ variant: "destructive", title: "Authentication Error" });

    // The store asks for an open cash drawer before any sale (Settings > Till): open it first.
    if (tillSettings.requireSession && canSell && canDrawer && !drawer.session) {
      toast({ variant: "destructive", title: t('cash.require.title'), description: t('cash.require.body') });
      drawer.setDialog("open");
      return;
    }

    if (cart.activeCart.items.length === 0) {
      toast({ title: t('pos.emptyCartTitle'), description: t('pos.emptyCartDescription') });
      return;
    }
    
    if (paymentType === 'CREDIT' && !customerId) {
        toast({ variant: "destructive", title: t('pos.customerRequiredTitle'), description: t('pos.customerRequiredDescription') });
        return;
    }

    if (!db) {
      toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: t('pos.tillNotReady') });
      return;
    }

    // Staff without `till_sell` (repair staff by default) cannot sell: the server would refuse the sale after it was printed.
    if (!canSell) {
      toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: user.posRole === "repair" ? t('pos.repairCannotSell') : t('pos.noSellPermission') });
      return;
    }

    // Clear the basket that was SOLD, not whichever is active when the save finishes.
    const soldIndex = cart.activeCartIndex;
    const soldItems = cart.activeCart.items;

    setIsCompleting(true);
    try {
      // A parked cart may be hours old: sell only at today's prices. If anything changed, show the new
      // prices and let the cashier check the total and confirm again.
      const [localProducts, localPacks] = await Promise.all([db.products.bulkGet(soldItems.filter((i) => !i.packId).map((i) => i.productId)), db.packs.bulkGet(soldItems.filter((i) => i.packId).map((i) => i.packId as string))]);
      const productPrices = new Map(localProducts.filter((p): p is NonNullable<typeof p> => !!p).map((p) => [p.id, p]));
      const packPrices = new Map(localPacks.filter((p): p is NonNullable<typeof p> => !!p).map((p) => [p.id, p]));
      const repriced = repriceCart(soldItems, productPrices, packPrices);
      if (repriced.changes.length > 0) {
        cart.replaceItems(soldIndex, repriced.items);
        const money = (n: number) => formatCurrency(n);
        toast({
          variant: "destructive",
          sound: 'warning',
          title: t('pos.pricesChangedTitle'),
          description: [
            ...repriced.changes.slice(0, 3).map((c) => c.newPrice === null ? t('pos.priceChangeRemoved', { name: c.name }) : t('pos.priceChangeLine', { name: c.name, oldPrice: money(c.oldPrice), newPrice: money(c.newPrice) })),
            ...(repriced.changes.length > 3 ? [t('pos.priceChangeMore', { count: repriced.changes.length - 3 })] : []),
            t('pos.pricesChangedConfirm'),
          ].join(' · '),
        });
        return;
      }

      // The sale is saved on this PC and queued in one step, then sent as soon as there is a
      // connection. It is recorded at the prices shown here; the server flags any that changed.
      const result = await recordSale(db, {
        items: soldItems,
        paymentType,
        customer: customers.find((c) => c.id === customerId) ?? null,
        amountPaid,
        discount,
        dueDate,
        cashier: { id: user.staff?.id ?? null, name: user.name },
      });
      syncNow();
      trackFeature(paymentType === 'CASH' ? 'sale.cash' : paymentType === 'CARD' ? 'sale.card' : 'sale.credit');

      // A credit sale paid with more than its total: the surplus pays down the old balance. The sale stands
      // either way; if this fails the cashier is told. Inside `isCompleting`, so a double click cannot repeat it.
      let paidOnOldDebt: { paid: number; newBalance: number } | null = null;
      if (paymentType === 'CREDIT' && customerId && oldDebtPaid > 0) {
        try {
          // Never more than the customer owes now (the sale itself left no debt).
          const owed = Math.max(0, (await db.customers.get(customerId))?.balance ?? 0);
          const paid = Math.min(roundMoney(oldDebtPaid), roundMoney(owed));
          if (paid > 0) {
            trackFeature('debt.pay_at_till');
            const res = await writes.addPayment({ customerId, amount: paid, notes: t('pos.pay.oldDebtNote', { receiptNo: result.sale.receiptNo }) });
            if (res && 'success' in res && res.success) paidOnOldDebt = { paid, newBalance: roundMoney(owed - paid) };
            else throw new Error('payment_failed');
          }
        } catch {
          toast({ variant: "destructive", sound: 'warning', title: t('pos.pay.oldDebtFailedTitle'), description: t('pos.pay.oldDebtFailedBody', { receiptNo: result.sale.receiptNo, amount: formatCurrency(oldDebtPaid) }) });
        }
      }

      if (print) {
        setLastOldDebt(paidOnOldDebt);
        setLastSale(result.sale);
        setShowReceipt(true);
      }
      // `totalAmount` is stored before the whole-sale discount.
      display.announcePaid(paidMessageOf(paymentType, amountPaid, result.sale.totalAmount - result.sale.discount));
      cart.clearCartAt(soldIndex);
      toast({
        sound: 'cash',
        title: t('pos.saleCompletedTitle'),
        description: `${t('pos.saleCompletedDescription')} #${result.sale.receiptNo}`,
      });
      // Sold past zero: one non-blocking toast per product (max 3).
      for (const w of result.soldPastZero.slice(0, 3)) {
        toast({ variant: "destructive", sound: 'warning', title: t('pos.soldPastZero', { title: w.title, stock: w.stockAfter }) });
      }
      // No receipt screen: the scanner is ready for the next customer.
      if (!print) focusBarcode();
      return true;
    } catch (error) {
      if (isOfflineBlocked(error)) {
        toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: t('offline.blocked.error') });
        return;
      }
      const code = error instanceof Error ? error.message : '';
      const known: Record<string, string> = {
        till_not_registered: t('pos.tillNotReady'),
        pack_unavailable: t('pos.packUnavailable'),
        empty_cart: t('pos.emptyCartDescription'),
        customer_required: t('pos.customerRequiredDescription'),
        invalid_quantity: t('pos.errors.invalid_quantity'),
        invalid_price: t('pos.errors.invalid_price'),
        too_many_lines: t('pos.errors.too_many_lines'),
        total_too_large: t('pos.errors.total_too_large'),
      };
      toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: known[code] ?? code });
    } finally {
      setIsCompleting(false);
    }
  };

  // A phone has neither the category filter nor the product search (the scan box finds products there): a filter set on
  // a wider screen must not hide products with no way to clear it.
  const listSearch = phone ? '' : searchTerm;
  const filteredProducts = useMemo(() => {
    return initialProducts.filter(product => {
        const matchesCategory = phone || selectedCategory === 'all' || product.categoryId === selectedCategory;
        // Same matching as the scan box: any language, brand, category, part of a barcode, a wrong letter.
        return matchesCategory && smartMatches(listSearch, describe(product));
    })
  }, [initialProducts, listSearch, selectedCategory, describe, phone]);

  const filteredPacks = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return packs;
    return packs.filter((pack) =>
      pack.name.toLowerCase().includes(q) || pack.items.some((i) => i.name.toLowerCase().includes(q))
    );
  }, [packs, listSearch]);

  const handleAddPack = (pack: SellablePack) => {
    cart.addPack(pack);
    focusBarcode();
  };

  useEffect(() => {
    focusBarcode();
  }, [cart.activeCartIndex, focusBarcode]);

  // Search palette quick actions: /pos?add=<product_id> and /pos?pack=<pack_id> add the item once.
  useDeepLink('add', (id) => {
    const product = initialProducts.find((p) => p.id === id);
    if (product) acceptProduct(product);
    else {
      toast({ variant: 'destructive', sound: 'warning', title: t('pos.scanError'), description: t('pos.productNotFound') });
      shakeScan();
    }
  });
  useDeepLink('pack', (id) => {
    const pack = packs.find((p) => p.id === id);
    if (pack) {
      setView('packs');
      handleAddPack(pack);
    }
  });

  // Quick sell from the search palette: /pos?sell=<product_id>&qty=<n>. The product goes into a NEW cart when the active one already
  // holds a sale in progress, at retail price, and the payment dialog opens at once. Cancelling it leaves the line in that cart.
  // (The open-drawer rule is checked when the sale is confirmed, as for any sale.)
  const tillReady = till.ready && !till.loading && !till.dbError && offline.phase !== 'blocked' && !(showReceipt && lastSale);
  useDeepLink('sell', (sell) => {
    const url = new URL(window.location.href);
    const qtyParam = url.searchParams.get('qty');
    url.searchParams.delete('qty');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);

    // `<id>:<qty>,<id>:<qty>` or the older `<id>` + `qty`.
    const wanted = parseSellParam(sell, qtyParam);
    const found: { product: Product; quantity: number }[] = [];
    const gone: string[] = [];
    for (const line of wanted) {
      const product = productsById.get(line.productId);
      if (product) found.push({ product, quantity: quickSellQuantity(line.quantity, product.unit) });
      else gone.push(line.productId);
    }
    if (gone.length > 0 || found.length === 0) {
      toast({ variant: 'destructive', sound: 'warning', title: t('pos.scanError'), description: t('pos.productNotFound') });
      shakeScan();
    }
    if (found.length === 0) return;
    if (!canSell) {
      toast({ variant: 'destructive', title: t('pos.saleFailedTitle'), description: user?.posRole === 'repair' ? t('pos.repairCannotSell') : t('pos.noSellPermission') });
      return;
    }
    const target = quickSellTarget(cart.carts, cart.activeCartIndex);
    if (target === 'full') {
      toast({ variant: 'destructive', sound: 'warning', title: t('pos.quickSellCartsFull') });
      return;
    }
    trackFeature('quick_sell.palette');
    cart.startQuickSale(found, target === 'new');
    setPayRequest((n) => n + 1);
  }, tillReady);

  // Settings > Keyboard shortcuts: back to the barcode box, a new cart.
  useShortcut("till_focus_scan", () => {
    barcodeInputRef.current?.focus();
    barcodeInputRef.current?.select();
  });
  useShortcut("till_new_cart", () => {
    if (cart.carts.length < 9) cart.addCart();
  });
  const productSearchRef = useRef<HTMLInputElement>(null);
  useShortcut("till_search_products", () => {
    productSearchRef.current?.focus();
    productSearchRef.current?.select();
  });
  const newCartKeys = useShortcutText("till_new_cart");

  // + / − (Settings > Keyboard shortcuts): one step on the line last added or increased, else the last line of the cart.
  const lastLineKey = useRef<string | null>(null);
  const lineQuantities = useRef<Map<string, number>>(new Map());
  const activeItems = cart.activeCart.items;
  useEffect(() => {
    const now = activeItems.map((i) => ({ key: lineKey(i), quantity: i.quantity }));
    const touched = touchedKey(lineQuantities.current, now);
    if (touched) lastLineKey.current = touched;
    lineQuantities.current = new Map(now.map((l) => [l.key, l.quantity]));
  }, [activeItems]);
  const stepLastLine = (dir: 1 | -1) => {
    const line = targetLine(activeItems, lastLineKey.current, lineKey);
    if (!line) return;
    const next = steppedQuantity(line, dir);
    if (next === null) return;
    lastLineKey.current = lineKey(line);
    cart.updateQuantity(lineKey(line), next);
  };
  useShortcut("till_qty_plus", () => stepLastLine(1));
  useShortcut("till_qty_minus", () => stepLastLine(-1));

  useShortcut("till_drawer", () => {
    if (!drawer.loaded || drawer.dialog) return;
    drawer.setDialog(drawer.session ? "close" : "open");
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // F1–F9 switch carts, wherever the cursor is (it is nearly always in the scan box; a scanner never sends F-keys).
      // The browser's own use of these keys (F1 help, F3 find, F5 reload, F6 address bar, F7…) is cancelled on the till,
      // also while a window is open over it: a reload in the middle of a payment must not happen by accident.
      // With Ctrl / ⌘ / Alt / Shift the key is left to the browser (Ctrl+F5 still reloads).
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const match = /^F([1-9])$/.exec(event.key);
      if (!match) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      cart.switchToOrAddCart(Number(match[1]) - 1);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [cart]);


  if (till.dbError) {
    return (
      <div className="flex h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
        <DatabaseZap className="h-10 w-10 text-destructive" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t('pos.dbUnavailableTitle')}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{t('pos.dbUnavailableBody')}</p>
      </div>
    );
  }
  if (till.loading) {
    return <div className="flex h-[calc(100vh-64px)] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!till.ready) {
    return (
      <div className="flex h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center">
        <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t('pos.firstSyncTitle')}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t('pos.firstSyncBody')}</p>
        <Button onClick={syncNow}>{t('pos.firstSyncRetry')}</Button>
      </div>
    );
  }

  // Offline too long: no new sales. Everything already saved can still be read, and receipts reprinted.
  if (offline.phase === 'blocked') {
    return (
      <div className="flex flex-col gap-2 p-4">
        <div className="flex justify-end"><TillSalesSheet /></div>
        <OfflineBlockedScreen view={offline} pending={syncState.pending} trying={trying} stillOffline={stillOffline} onTrySync={() => void trySync()} onDownloadRescue={() => void rescue.download()} rescuing={rescue.rescuing} />
      </div>
    );
  }

  if (showReceipt && lastSale) {
    return (
      <>
        <Receipt sale={lastSale} autoPrint oldDebt={lastOldDebt} onDone={() => {
            setShowReceipt(false);
            display.announceIdle();
            setLastSale(null);
            setLastOldDebt(null);
            focusBarcode();
        }} />
        {saleDone && <SaleDoneFlash key={saleDone.id} change={saleDone.change} onDone={clearSaleDone} />}
      </>
    );
  }
  
  // The cart card and the pay dialog, placed in the cart column (wide) or in the bottom bar and its sheet (narrow).
  const imageOf = (productId: string) => imageById.get(productId);
  const cartCard = (
    <Card className="flex h-full flex-col shadow-lg max-lg:border-0 max-lg:shadow-none">
      <CardHeader className="p-3 sm:p-6">
        <div className="flex items-center gap-2 flex-wrap">
          <TooltipProvider>
            {cart.carts.map((_, index) => (
              <Tooltip key={index}>
                <TooltipTrigger asChild>
                  <Button
                    variant={cart.activeCartIndex === index ? 'secondary' : 'ghost'}
                    size="sm"
                    className="relative pe-2"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('.delete-cart-btn')) {
                        return;
                      }
                      cart.switchCart(index);
                    }}
                  >
                    {t('pos.cartTab', { n: index + 1 })}
                    {cart.carts.length > 1 && (
                      <div
                        className="delete-cart-btn absolute -top-1 -end-1 p-0.5 rounded-full bg-muted-foreground/30 hover:bg-destructive"
                        onClick={(e) => {
                          e.stopPropagation();
                          cart.removeCart(index);
                        }}
                      >
                        <X className="h-3 w-3 text-background" />
                      </div>
                    )}
                  </Button>
                </TooltipTrigger>
                {index < 9 && (
                  <TooltipContent>
                    <p>Shortcut: F{index + 1}</p>
                  </TooltipContent>
                )}
              </Tooltip>
            ))}
            {cart.carts.length < 9 && (
                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => { trackFeature('cart.new'); cart.addCart(); }} title={newCartKeys || undefined}>
                    <PlusCircle className="h-4 w-4" />
                </Button>
            )}
          </TooltipProvider>
        </div>
        {hasLevels && (
          <div className="mt-2">
            <PriceLevelSwitch level={activeLevel} onChange={changeLevel} />
          </div>
        )}
      </CardHeader>
      <CartSummary cart={cart} />
    </Card>
  );
  const payDialog = (
    <CompleteSaleDialog
      onConfirm={handleCompleteSale}
      cart={cart}
      isCompleting={isCompleting}
      customers={customers}
      onSaleRecorded={handleSaleRecorded}
      openRequest={payRequest}
      hideTrigger={!wide}
    />
  );

  // Side by side from `lg`: the cart takes about a third (320–480px). Below that the page scrolls through the
  // products, and the cart is a bar stuck to the bottom of the screen that opens it in a sheet (MobileCartBar).
  return (
    <>
    <div className="grid gap-3 p-3 sm:gap-4 sm:p-4 lg:h-[calc(100vh-64px)] lg:max-h-full lg:grid-cols-[minmax(0,1fr)_clamp(320px,34%,480px)] lg:overflow-hidden">
      <div className="flex min-w-0 flex-col gap-3 sm:gap-4 lg:overflow-hidden">
        <Card>
          {/* On a phone the scan box stands alone: no title or tip, and the drawer chip moves into its row. */}
          {!phone && (
          <CardHeader className="p-4 pb-3 sm:p-6 sm:pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex flex-wrap items-center gap-2">{t('pos.scanProductTitle')} <ShortcutHint id="till_focus_scan" /></CardTitle>
              <div className="flex flex-wrap items-center gap-2"><CashDrawerChip drawer={drawer} /><OpenDisplayButton onOpen={display.openDisplay} /><TillSalesSheet /></div>
            </div>
            <CardDescription className="hidden sm:block">{t('pos.scanProductDescription')} {t('pos.quickSellTip')}</CardDescription>
          </CardHeader>
          )}
          <CardContent className={phone ? "p-2" : "p-4 pt-0 sm:p-6 sm:pt-0"}>
            <form onSubmit={(e) => { e.preventDefault(); handleBarcodeScan(); }}>
              <div className="relative flex gap-2">
                {phone && <CashDrawerChip drawer={drawer} />}
                {suggestions.length > 0 && barcode.trim() !== '' && (
                  <ul id="till-find-results" role="listbox" className="absolute inset-x-0 top-full z-30 mt-2 max-h-[60vh] overflow-y-auto rounded-2xl border bg-popover p-1.5 shadow-xl">
                    {suggestions.map(({ product, itemIndex, typed, quantity }, index) => (
                      <li key={`${itemIndex}:${product.id}`} role="option" aria-selected={index === pickedIndex}>
                        {manyItems && suggestions[index - 1]?.itemIndex !== itemIndex && (
                          <p className="px-2.5 pb-0.5 pt-1.5 text-xs font-semibold text-primary"><bdi dir="auto">{typed}</bdi></p>
                        )}
                        <button
                          type="button"
                          // Keep the cursor in the scan box: the next scan must land there.
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setPick(index)}
                          onClick={() => { acceptProduct(product, quantity); setBarcode(basket ? basketTextWithout(basket, itemIndex) : ''); setPick(0); focusBarcode(); }}
                          className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-start", index === pickedIndex && "bg-accent")}
                        >
                          {product.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={product.image} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-muted object-cover" />
                          ) : (
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><PackageSearch className="h-5 w-5" /></span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{product.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[product.category?.name, product.barcodes?.[0]?.code].filter(Boolean).join(' · ')} · {t('pos.inStock', { count: Math.round((product.stock - (inCarts.get(product.id) ?? 0)) * 1000) / 1000 })}
                            </span>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-bold tabular-nums">{quantity !== undefined ? <bdi dir="ltr">{quantity} × {formatCurrency(product.price)}</bdi> : formatCurrency(product.price)}</span>
                          {index === pickedIndex && <kbd className="hidden shrink-0 rounded-md border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-bold text-muted-foreground kbd:inline">Enter</kbd>}
                        </button>
                      </li>
                    ))}
                    {basket && <li role="presentation" className="px-2.5 pb-1 pt-2 text-xs text-muted-foreground">{t('pos.quickBasketKeys')}</li>}
                  </ul>
                )}
                <Input
                  ref={barcodeInputRef}
                  // Empty box: + / − change the last line instead of being typed (see plainKeyAllowed).
                  data-plain-keys=""
                  placeholder={t('pos.scanPlaceholder')}
                  value={barcode}
                  onChange={(e) => { lastKeyAt.current = Date.now(); setBarcode(e.target.value); setPick(0); }}
                  onKeyDown={(e) => {
                    // Tab adds the highlighted match of the item being typed to the cart and takes it out of the box. A scanner that ends
                    // a code with Tab is not a person typing: it keeps the old behaviour.
                    if (e.key === 'Tab' && !e.shiftKey && basket && !looksLikeScan(barcode.trim(), Date.now() - lastKeyAt.current)) {
                      e.preventDefault();
                      const plan = planTab(basket, findables, basketPick);
                      if (plan?.kind === 'add') {
                        trackFeature('quick_sell.box');
                        acceptProduct(plan.product.product, plan.quantity);
                        setBarcode(plan.rest);
                        setPick(0);
                      } else if (plan) {
                        toast({ variant: "destructive", sound: "warning", title: t('pos.scanError'), description: t('pos.quickBasketMissing', { terms: plan.term }) });
                        shakeScan();
                      }
                      return;
                    }
                    if (suggestions.length === 0) return;
                    if (e.key === 'ArrowDown') { e.preventDefault(); setPick((pickedIndex + 1) % suggestions.length); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); setPick((pickedIndex - 1 + suggestions.length) % suggestions.length); }
                    else if (e.key === 'Escape') { e.preventDefault(); setBarcode(''); }
                  }}
                  autoComplete="off"
                  aria-label={t('pos.scanPlaceholder')}
                  role="combobox"
                  aria-expanded={suggestions.length > 0}
                  aria-controls="till-find-results"
                  aria-autocomplete="list"
                />
                {canFilm && <CameraScanButton onCode={(code) => { trackFeature('till.camera_scan'); void handleBarcodeScan(code); }} />}
                {/* On a phone the camera takes this place until something is typed. */}
                {!(phone && canFilm && !barcode) && (
                <Button type="submit" disabled={isSearching || !barcode} className="shrink-0 sm:min-w-[100px]" aria-label={phone ? t('pos.addButton') : undefined}>
                  {isSearching ? <Loader2 className="h-4 w-4 animate-spin"/> : <Scan className={phone ? "h-4 w-4" : "me-2 h-4 w-4"} />}
                  {isSearching || phone ? '' : t('pos.addButton')}
                </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
        
        <Card className="flex min-h-[420px] flex-grow flex-col overflow-hidden lg:min-h-0">
            {phone ? (
            <CardHeader className="p-2 pb-0">
                <div className="flex gap-2" role="tablist">
                    {(['products', 'packs'] as const).map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={view === tab}
                            onClick={() => setView(tab)}
                            className={cn(
                                "h-8 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                view === tab ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground active:bg-accent"
                            )}
                        >
                            {tab === 'packs' ? `${t('pos.packsTitle')} (${packs.length})` : t('pos.productsTitle')}
                        </button>
                    ))}
                </div>
            </CardHeader>
            ) : (
            <CardHeader className="p-4 pb-2 sm:p-6 sm:pb-2">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <CardTitle className="flex items-center gap-2">
                        <PackageSearch />
                        {view === 'packs' ? t('pos.packsTitle') : t('pos.productsTitle')}
                    </CardTitle>
                    <div className="flex shrink-0 gap-1" role="tablist">
                        <Button size="sm" variant={view === 'products' ? 'secondary' : 'ghost'} role="tab" aria-selected={view === 'products'} onClick={() => setView('products')}>
                            {t('pos.productsTitle')}
                        </Button>
                        <Button size="sm" variant={view === 'packs' ? 'secondary' : 'ghost'} role="tab" aria-selected={view === 'packs'} onClick={() => setView('packs')}>
                            {t('pos.packsTitle')} ({packs.length})
                        </Button>
                    </div>
                    <div className="flex min-w-0 flex-1 basis-full flex-wrap justify-end gap-2 sm:basis-auto">
                        <div className="relative min-w-[150px] flex-1 sm:max-w-xs">
                            <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                            <span className="pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 lg:block"><ShortcutHint id="till_search_products" /></span>
                            <Input 
                                ref={productSearchRef}
                                type="search"
                                placeholder={view === 'packs' ? t('pos.searchPacksPlaceholder') : t('pos.searchProductsPlaceholder')}
                                className="ps-9 lg:pe-16"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                        {view === 'products' && !phone && (
                        <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                            <SelectTrigger className="w-auto min-w-[130px] max-w-[180px] flex-1">
                                <SelectValue placeholder={t('pos.allCategories')} />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">{t('pos.allCategories')}</SelectItem>
                                {categories.map(category => (
                                    <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        )}
                    </div>
                </div>
            </CardHeader>
            )}
            <CardContent className="flex flex-grow flex-col overflow-hidden p-2">
                {view === 'products' && !phone && <FavoritesRow products={favoriteProducts} onAdd={handleAddToCart} />}
                <ScrollArea className={cn("min-h-0 lg:h-auto lg:flex-1", phone && "[&>[data-radix-scroll-area-viewport]>div]:!block")}>
                    {view === 'packs'
                        ? <PackGrid packs={filteredPacks} onAddToCart={handleAddPack} />
                        : <ProductGrid products={filteredProducts} onAddToCart={handleAddToCart} inCarts={inCarts} favoriteIds={canPin && !phone ? favoriteIds : undefined} onTogglePin={canPin && !phone ? handleTogglePin : undefined} onAddCarton={handleAddCarton} layout={phone ? 'list' : 'grid'} />}
                </ScrollArea>
            </CardContent>
        </Card>
      </div>

      {wide && (
        <div className="flex min-w-0 flex-col gap-3 sm:gap-4 lg:h-full lg:max-h-full">
          <div className="lg:h-auto lg:min-h-0 lg:flex-grow">{cartCard}</div>
          {payDialog}
        </div>
      )}
      <WeightInputDialog 
        isOpen={isWeightModalOpen}
        onOpenChange={onWeightModalClose}
        product={selectedProductForWeight}
        onConfirm={handleWeightSubmit}
      />
      {saleDone && <SaleDoneFlash key={saleDone.id} change={saleDone.change} onDone={clearSaleDone} />}
    </div>
    {!wide && (
      <MobileCartBar cart={cart} cartCard={cartCard} payDialog={payDialog} onPay={() => setPayRequest((n) => n + 1)} busy={isCompleting} imageOf={imageOf} />
    )}
    </>
  );
}
