
"use client";

import { useState, useCallback, useMemo, useEffect } from 'react';
import { calculateCartTotals } from '@/lib/cart-math';
import { CartItem } from '@/types';
import type { Product } from "@/types";
import type { SellablePack } from "@/lib/blink/types/sales";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from 'react-i18next';
import { useSound } from '@/context/sound-context';
import { playSound } from '@/lib/sounds';

type Cart = {
  items: CartItem[];
  subtotal: number;
  totalItems: number;
  totalAmount: number;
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

const getInitialState = (): MultiCartState => {
    if (typeof window === 'undefined') {
        return emptyState();
    }
    try {
        const storedState = localStorage.getItem('multiCartState');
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
  const [state, setState] = useState<MultiCartState>(getInitialState);
  const { toast } = useToast();
  const { t } = useTranslation("translation");
  const { playScanBeep } = useSound();

  const { carts, activeCartIndex } = state;

  useEffect(() => {
    try {
        localStorage.setItem('multiCartState', JSON.stringify(state));
    } catch (error) {
        console.error("Error writing to localStorage", error);
    }
  }, [state]);

  const updateCart = useCallback((index: number, newItems: CartItem[]) => {
    setState(prevState => {
        const newCarts = [...prevState.carts];
        const newTotals = calculateCartTotals(newItems);
        newCarts[index] = { ...newCarts[index], items: newItems, ...newTotals };
        return { ...prevState, carts: newCarts };
    })
  }, []);

  const addItem = useCallback((product: Product, quantity = 1) => {
    const activeCartItems = carts[activeCartIndex].items;
    const existingItem = activeCartItems.find((item) => item.productId === product.id);

    let newItems: CartItem[];
    if (existingItem) {
      const newQuantity = existingItem.quantity + quantity;
      if (newQuantity <= product.stock) {
        newItems = activeCartItems.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: newQuantity }
            : item
        );
      } else {
        toast({
          variant: "destructive",
          sound: "warning",
          title: t('cart.outOfStockTitle'),
          description: t('cart.cannotAddMore', { productName: product.name }),
        });
        return;
      }
    } else {
      if (product.stock >= quantity) {
        newItems = [...activeCartItems, { productId: product.id, name: product.name, price: product.price, quantity, stock: product.stock, unit: product.unit as 'EACH' | 'KG' | 'G' | 'L' | 'ML' }];
      } else {
        toast({
          variant: "destructive",
          sound: "warning",
          title: t('cart.outOfStockTitle'),
          description: t('cart.isOutOfStock', { productName: product.name }),
        });
        return;
      }
    }
    playScanBeep();
    updateCart(activeCartIndex, newItems);
  }, [carts, activeCartIndex, toast, t, playScanBeep]);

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

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) playSound('delete');
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const activeCartItems = prevState.carts[index].items;
      const newItems = quantity <= 0
        ? activeCartItems.filter((item) => item.productId !== productId)
        : activeCartItems.map((item) =>
            item.productId === productId ? { ...item, quantity } : item
          );
      const newCarts = [...prevState.carts];
      newCarts[index] = { ...newCarts[index], items: newItems, ...calculateCartTotals(newItems) };
      return { ...prevState, carts: newCarts };
    });
  }, []);

  const removeItem = useCallback((productId: string) => {
    playSound('delete');
    setState(prevState => {
      const index = prevState.activeCartIndex;
      const newItems = prevState.carts[index].items.filter(
        (item) => item.productId !== productId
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
      updateQuantity,
      removeItem,
      clearCart,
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
      updateQuantity,
      removeItem,
      clearCart,
      addCart,
      removeCart,
      switchCart,
      switchToOrAddCart,
    ]
  );
};
