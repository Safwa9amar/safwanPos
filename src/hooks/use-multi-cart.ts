
"use client";

import { useState, useCallback, useMemo, useEffect } from 'react';
import { calculateCartTotals } from '@/lib/cart-math';
import { withLinePrice, type LinePriceResult } from '@/lib/line-price';
import { cartonLine, lineKey } from '@/lib/carton';
import { applyLevel, itemAtLevel, type PriceLevel } from '@/lib/price-levels';
import { CartItem } from '@/types';
import type { Product } from "@/types";
import type { SellablePack } from "@/lib/blink/types/sales";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from 'react-i18next';
import { useSound } from '@/context/sound-context';
import { useAuth } from '@/context/auth-context';
import { playSound } from '@/lib/sounds';

type Cart = {
  items: CartItem[];
  subtotal: number;
  totalItems: number;
  totalAmount: number;
  /** The price level of this basket (2 = semi-wholesale, 3 = wholesale). Absent = retail; an emptied basket is retail again. */
  level?: PriceLevel;
};

const createEmptyCart = (): Cart => ({
  items: [],
  subtotal: 0,
  totalItems: 0,
  totalAmount: 0,
});

/** The shape persisted to `localStorage` between sessions. */
type MultiCartState = {
  carts: Cart[];
  activeCartIndex: number;
};

const emptyState = (): MultiCartState => ({
  carts: [createEmptyCart()],
  activeCartIndex: 0,
});

/** One basket set per store: switching store must never show (or sell) another shop's parked carts. */
const storageKey = (storeId: string) => `multiCartState:${storeId}`;
/** The key before carts were scoped by store. Ignored, and removed so it cannot leak either. */
const LEGACY_KEY = 'multiCartState';

const readState = (storeId: string | null): MultiCartState => {
    if (typeof window === 'undefined') {
        return emptyState();
    }
    try {
        localStorage.removeItem(LEGACY_KEY);
        const storedState = storeId ? localStorage.getItem(storageKey(storeId)) : null;
        if (storedState) {
            // `JSON.parse` is `any`; the checks below are what make it a
            // `MultiCartState`, so the cast happens after they pass.
            const parsedState = JSON.parse(storedState) as Partial<MultiCartState>;
            if (Array.isArray(parsedState.carts) && typeof parsedState.activeCartIndex === 'number') {
                if (parsedState.carts.length === 0) {
                     return emptyState();
                }
                return parsedState as MultiCartState;
            }
        }
    } catch (error) {
        console.error("Error reading from localStorage", error);
    }
    return emptyState();
};


export const useMultiCart = () => {
  const { user } = useAuth();
  const storeId = user?.storeId ?? null;
  const [state, setState] = useState<MultiCartState>(() => readState(storeId));
  const [loadedFor, setLoadedFor] = useState<string | null>(storeId);
  // Another store signed in: load ITS carts (state adjusted during render, not in an effect).
  if (loadedFor !== storeId) {
    setLoadedFor(storeId);
    setState(readState(storeId));
  }
  const { toast } = useToast();
  const { t } = useTranslation("translation");
  const { playScanBeep } = useSound();

  const { carts, activeCartIndex } = state;

  useEffect(() => {
    if (!storeId || loadedFor !== storeId) return;
    try {
        localStorage.setItem(storageKey(storeId), JSON.stringify(state));
    } catch (error) {
        console.error("Error writing to localStorage", error);
    }
  }, [state, storeId, loadedFor]);

  const updateCart = useCallback((index: number, newItems: CartItem[]) => {
    setState(prevState => {
        const newCarts = [...prevState.carts];
        const newTotals = calculateCartTotals(newItems);
        newCarts[index] = { ...newCarts[index], items: newItems, ...newTotals };
        return { ...prevState, carts: newCarts };
    })
  }, []);

  /** `price` + `manual`: a line added at a price other than the catalogue's (a scale barcode that printed a total). */
  const addItem = useCallback((product: Product, quantity = 1, custom?: { price: number; manual: "override" }) => {
    const activeCartItems = carts[activeCartIndex].items;
    const level = carts[activeCartIndex].level ?? 1;
    // The loose-unit line only: a carton of the same product is a line of its own.
    const existingItem = activeCartItems.find((item) => item.productId === product.id && !item.carton);

    let newItems: CartItem[];
    if (existingItem) {
      // The till may sell past zero: no stock cap here. The server warns after the sale.
      const newQuantity = existingItem.quantity + quantity;
      newItems = activeCartItems.map((item) =>
        item === existingItem
          ? { ...item, quantity: newQuantity }
          : item
      );
    } else {
      const line: CartItem = { productId: product.id, name: product.name, price: custom?.price ?? product.price, quantity, stock: product.stock, unit: product.unit as 'EACH' | 'KG' | 'G' | 'L' | 'ML', ...(custom ? { listPrice: product.price, manual: custom.manual } : {}) };
      // A new line follows the basket's price level (a scale label's own price is kept).
      newItems = [...activeCartItems, custom ? line : itemAtLevel(line, product, level)];
    }
    playScanBeep();
    updateCart(activeCartIndex, newItems);
  }, [carts, activeCartIndex, playScanBeep]);

  /** Several products at once into the ACTIVE basket, in ONE state update (a loop of `addItem` would each start from the same stale basket). */
  const addItems = useCallback((entries: { product: Product; quantity: number }[]) => {
    if (entries.length === 0) return;
    const level = carts[activeCartIndex].level ?? 1;
    let items = [...carts[activeCartIndex].items];
    for (const { product, quantity } of entries) {
      const existing = items.find((item) => item.productId === product.id && !item.carton);
      if (existing) {
        items = items.map((item) => (item === existing ? { ...item, quantity: Math.round((item.quantity + quantity) * 1000) / 1000 } : item));
      } else {
        const line: CartItem = { productId: product.id, name: product.name, price: product.price, quantity, stock: product.stock, unit: product.unit as 'EACH' | 'KG' | 'G' | 'L' | 'ML' };
        items.push(itemAtLevel(line, product, level));
      }
    }
    playScanBeep();
    updateCart(activeCartIndex, items);
  }, [carts, activeCartIndex, playScanBeep, updateCart]);

  /**
   * A quick sale (`/pos?sell=`): the lines as the only lines of a retail basket, in ONE state update. `fresh` opens a
   * new basket for them (the active one holds a sale in progress); otherwise the active basket, which is empty, is used.
   */
  const startQuickSale = useCallback((entries: { product: Product; quantity: number }[], fresh: boolean) => {
    const lines: CartItem[] = entries.map(({ product, quantity }) => ({ productId: product.id, name: product.name, price: product.price, quantity, stock: product.stock, unit: product.unit as 'EACH' | 'KG' | 'G' | 'L' | 'ML' }));
    playScanBeep();
    setState(prev => {
      const base = fresh ? [...prev.carts, createEmptyCart()] : [...prev.carts];
      const index = fresh ? base.length - 1 : prev.activeCartIndex;
      const { level: _old, ...rest } = base[index];
      void _old;
      base[index] = { ...rest, items: lines, ...calculateCartTotals(lines) };
      return { ...prev, carts: base, activeCartIndex: index };
    });
  }, [playScanBeep]);

  /** `cartons` whole cartons of a product, as a line of their own (a second carton scan adds to it, never to the loose-unit line). */
  const addCarton = useCallback((product: Product, cartons = 1) => {
    const fresh = cartonLine(product, cartons);
    if (!fresh) return;
    const activeCartItems = carts[activeCartIndex].items;
    const existing = activeCartItems.find((item) => item.productId === product.id && item.carton);
    const newItems = existing
      ? activeCartItems.map((item) => (item === existing ? { ...item, quantity: Math.round((item.quantity + fresh.quantity) * 1000) / 1000 } : item))
      : [...activeCartItems, fresh];
    playScanBeep();
    updateCart(activeCartIndex, newItems);
  }, [carts, activeCartIndex, playScanBeep, updateCart]);

  /** Switches the basket's price level and re-prices its lines (`find` looks a product up by id; hand prices, cartons and packs stay). */
  const setLevel = useCallback((level: PriceLevel, find: (productId: string) => Parameters<typeof itemAtLevel>[1]) => {
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const cart = prevState.carts[index];
      const newItems = applyLevel(cart.items, level, find);
      const newCarts = [...prevState.carts];
      const { level: _old, ...rest } = cart;
      void _old;
      newCarts[index] = { ...rest, ...(level === 1 ? {} : { level }), items: newItems, ...calculateCartTotals(newItems) };
      return { ...prevState, carts: newCarts };
    });
  }, []);

  /** A pack is one line at its pack price: `pack:<id>` keys it, `packId` is what the sale sends. */
  const addPack = useCallback((pack: SellablePack) => {
    const key = `pack:${pack.id}`;
    const activeCartItems = carts[activeCartIndex].items;
    const existing = activeCartItems.find((item) => item.productId === key);
    const quantity = (existing?.quantity ?? 0) + 1;
    if (quantity > pack.maxSellable) {
      toast({
        variant: "destructive",
        sound: "warning",
        title: t('cart.outOfStockTitle'),
        description: existing ? t('cart.cannotAddMore', { productName: pack.name }) : t('cart.isOutOfStock', { productName: pack.name }),
      });
      return;
    }
    const newItems: CartItem[] = existing
      ? activeCartItems.map((item) => (item.productId === key ? { ...item, quantity, stock: pack.maxSellable } : item))
      : [...activeCartItems, { productId: key, packId: pack.id, packItems: pack.items, name: pack.name, price: pack.price, quantity: 1, stock: pack.maxSellable, unit: 'EACH' }];
    playScanBeep();
    updateCart(activeCartIndex, newItems);
  }, [carts, activeCartIndex, toast, t, playScanBeep, updateCart]);

  /** `key` is a line key (`lineKey`): the product id of a loose-unit line, `<id>#carton` of its carton line, `pack:<id>` of a pack. */
  const updateQuantity = useCallback((key: string, quantity: number) => {
    if (quantity <= 0) playSound('delete');
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const activeCartItems = prevState.carts[index].items;
      const newItems = quantity <= 0
        ? activeCartItems.filter((item) => lineKey(item) !== key)
        : activeCartItems.map((item) =>
            lineKey(item) === key ? { ...item, quantity } : item
          );
      const newCarts = [...prevState.carts];
      newCarts[index] = { ...newCarts[index], items: newItems, ...calculateCartTotals(newItems) };
      return { ...prevState, carts: newCarts };
    });
  }, []);

  /** Gives one line a discounted / typed price (or, with `manual: null`, takes the change back). Pack lines are never changed. */
  const changeLinePrice = useCallback((key: string, result: Extract<LinePriceResult, { ok: true }>) => {
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const newItems = prevState.carts[index].items.map((item) => (lineKey(item) === key && !item.packId && !item.carton ? withLinePrice(item, result) : item));
      const newCarts = [...prevState.carts];
      newCarts[index] = { ...newCarts[index], items: newItems, ...calculateCartTotals(newItems) };
      return { ...prevState, carts: newCarts };
    });
  }, []);

  const removeItem = useCallback((key: string) => {
    playSound('delete');
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const newItems = prevState.carts[index].items.filter(
        (item) => lineKey(item) !== key
      );
      const newCarts = [...prevState.carts];
      newCarts[index] = { ...newCarts[index], items: newItems, ...calculateCartTotals(newItems) };
      return { ...prevState, carts: newCarts };
    });
  }, []);

  const clearCart = useCallback(() => {
    // When a sale is completed, we replace the active cart with an empty one.
    setState(prevState => {
        const newCarts = [...prevState.carts];
        newCarts[prevState.activeCartIndex] = createEmptyCart();
        return { ...prevState, carts: newCarts };
    })
  }, []);
  
  /** Empties ONE basket (the one that was sold, not whichever is active by the time the sale is saved). */
  const clearCartAt = useCallback((index: number) => {
    setState(prevState => {
        if (index < 0 || index >= prevState.carts.length) return prevState;
        const newCarts = [...prevState.carts];
        newCarts[index] = createEmptyCart();
        return { ...prevState, carts: newCarts };
    })
  }, []);

  /** Swaps a basket's lines (e.g. after re-pricing them) and recomputes its totals. */
  const replaceItems = useCallback((index: number, items: CartItem[]) => {
    updateCart(index, items);
  }, [updateCart]);

  const addCart = useCallback(() => {
    if (carts.length < 9) {
      setState(prev => {
        const newCarts = [...prev.carts, createEmptyCart()];
        return { ...prev, carts: newCarts, activeCartIndex: newCarts.length - 1 };
      });
    }
  }, [carts.length]);

  const removeCart = useCallback((indexToRemove: number) => {
    if (carts.length <= 1) return;

    setState(prev => {
        const newCarts = prev.carts.filter((_, index) => index !== indexToRemove);
        const newActiveIndex = prev.activeCartIndex >= indexToRemove ? Math.max(0, prev.activeCartIndex - 1) : prev.activeCartIndex;
        return { carts: newCarts, activeCartIndex: newActiveIndex };
    });
  }, [carts.length]);

  const switchCart = useCallback((index: number) => {
    if (index >= 0 && index < carts.length) {
      setState(prev => ({ ...prev, activeCartIndex: index }));
    }
  }, [carts.length]);
  
  const switchToOrAddCart = useCallback((targetIndex: number) => {
    if (targetIndex >= 0 && targetIndex < 9) {
      setState(prev => {
        if (targetIndex < prev.carts.length) {
          return { ...prev, activeCartIndex: targetIndex };
        } else {
          const newCartsToAdd = targetIndex - prev.carts.length + 1;
          const newEmptyCarts = Array(newCartsToAdd).fill(null).map(() => createEmptyCart());
          return { ...prev, carts: [...prev.carts, ...newEmptyCarts], activeCartIndex: targetIndex };
        }
      });
    }
  }, []);

  const activeCart = useMemo(() => {
    return carts[activeCartIndex] || createEmptyCart();
  }, [carts, activeCartIndex]);

  // Memoised so consumers that depend on the whole cart object (the POS page's
  // keyboard listener, for one) do not re-run on every render.
  return useMemo(
    () => ({
      carts,
      activeCartIndex,
      activeCart,
      addItem,
      addPack,
      addCarton,
      addItems,
      startQuickSale,
      setLevel,
      updateQuantity,
      changeLinePrice,
      removeItem,
      clearCart,
      clearCartAt,
      replaceItems,
      addCart,
      removeCart,
      switchCart,
      switchToOrAddCart,
    }),
    [
      carts,
      activeCartIndex,
      activeCart,
      addItem,
      addPack,
      addCarton,
      addItems,
      startQuickSale,
      setLevel,
      updateQuantity,
      changeLinePrice,
      removeItem,
      clearCart,
      clearCartAt,
      replaceItems,
      addCart,
      removeCart,
      switchCart,
      switchToOrAddCart,
    ]
  );
};
