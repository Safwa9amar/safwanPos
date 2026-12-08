
"use client";

import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { CartItem as CartItemType } from '@/types';
import { useMultiCart } from '@/hooks/use-multi-cart';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRef } from "react";
import { Minus, Plus, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '@/hooks/use-currency';
import { packContentsLabel } from '@/lib/blink/types/sales';
import { lineTotal } from "@/lib/cart-math";
import { useAuth } from "@/context/auth-context";
import type { TillSettings } from "@/lib/till-settings";
import { canChangeLinePrice, discountPercentOf, hasManualPrice } from "@/lib/line-price";
import { LinePricePopover } from "./line-price-popover";
import { SALE_LIMITS } from "@/lib/offline/sale";
import { useValueChange } from "@/hooks/use-value-change";
import { flashEl, popEl } from "@/lib/motion-fx";
import { useActor } from "@/hooks/use-permission";

const MIN_QUANTITY = SALE_LIMITS.minQuantity;
const MAX_QUANTITY = SALE_LIMITS.maxQuantity;

export function CartItem({ item, cart, tillSettings }: { item: CartItemType, cart: ReturnType<typeof useMultiCart>, tillSettings: TillSettings }) {
  const { toast } = useToast();
  const rowRef = useRef<HTMLDivElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  // Quantity changed: the number pops; it grew: the line flashes (a repeat scan restarts both).
  useValueChange(item.quantity, (before, after) => {
    popEl(qtyRef.current);
    if (after > before) flashEl(rowRef.current);
  });
  const { t } = useTranslation("translation");
  const { formatCurrency } = useCurrency();

  const isWeighted = isWeightedUnit(item.unit);
  const { user } = useAuth();
  const role = useActor();
  // Packs keep their price; everyone else needs the store's permission (owner / manager always).
  const canEditPrice = !item.packId && canChangeLinePrice(role, tillSettings);
  const changed = hasManualPrice(item);
  const percent = changed && item.listPrice !== undefined ? discountPercentOf(item.listPrice, item.price) : 0;

  const handleQuantityChange = (newQuantityStr: string) => {
    const newQuantity = isWeighted ? Math.round(parseFloat(newQuantityStr) * 1000) / 1000 : parseInt(newQuantityStr);

    if (isNaN(newQuantity) || newQuantity <= 0) {
        cart.updateQuantity(item.productId, 1);
        return;
    }
    // The server refuses a line under 0.001 or over 999999: keep the cart inside those bounds.
    if (newQuantity > MAX_QUANTITY) {
        cart.updateQuantity(item.productId, MAX_QUANTITY);
        toast({ variant: "destructive", title: t('pos.quantityRange', { min: MIN_QUANTITY, max: MAX_QUANTITY }) });
        return;
    }
    if (newQuantity < MIN_QUANTITY) {
        cart.updateQuantity(item.productId, MIN_QUANTITY);
        toast({ variant: "destructive", title: t('pos.quantityRange', { min: MIN_QUANTITY, max: MAX_QUANTITY }) });
        return;
    }

    // Products may be sold past zero (the server warns after the sale); packs stay capped.
    if(item.packId && newQuantity > item.stock) {
        cart.updateQuantity(item.productId, item.stock);
        toast({
          variant: "destructive",
          title: t('cart.stockLimitReachedTitle'),
          description: t('cart.stockLimitReachedDescription', { stock: item.stock, itemName: item.name }),
        });
    } else {
        cart.updateQuantity(item.productId, newQuantity);
    }
  }

  const increment = () => {
    if (!item.packId || item.quantity < item.stock) {
        const newQuantity = Math.min(MAX_QUANTITY, isWeighted ? item.quantity + 0.1 : item.quantity + 1);
        // toFixed to avoid floating point issues
        cart.updateQuantity(item.productId, parseFloat(newQuantity.toFixed(3)));
    }
  }

  const decrement = () => {
    const newQuantity = isWeighted ? item.quantity - 0.1 : item.quantity - 1;
    cart.updateQuantity(item.productId, parseFloat(newQuantity.toFixed(3)));
  }

  return (
    // Two rows so the controls always fit: name + remove on top, then
    // quantity stepper and line total. Long names wrap to two lines.
    <div ref={rowRef} className="-mx-2 min-w-0 space-y-2 rounded-lg px-2">
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words font-medium leading-snug" title={item.name}>
            {item.name}
          </p>
          <div className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            {changed && item.listPrice !== undefined && <s className="whitespace-nowrap tabular-nums">{formatCurrency(item.listPrice)}</s>}
            <span className={changed ? "whitespace-nowrap font-medium tabular-nums text-foreground" : "whitespace-nowrap tabular-nums"}>
              {formatCurrency(item.price)} {isWeighted ? `/ ${item.unit}` : ''}
            </span>
            {changed && (
              <span className="rounded bg-primary/10 px-1.5 text-xs font-semibold text-primary whitespace-nowrap">
                {percent > 0 ? <bdi dir="ltr">{`−${percent}%`}</bdi> : t('pos.linePrice.badgeChanged')}
              </span>
            )}
            {canEditPrice && <LinePricePopover item={item} role={role} settings={tillSettings} onApply={(r) => cart.changeLinePrice(item.productId, r)} />}
          </div>
          {item.packItems && item.packItems.length > 0 && (
            <p className="truncate text-xs text-muted-foreground" title={packContentsLabel(item.packItems, t('pos.packFree'))}>
              {packContentsLabel(item.packItems, t('pos.packFree'))}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('cart.removeItem')}
          title={t('cart.removeItem')}
          className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          onClick={() => cart.removeItem(item.productId)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={decrement} disabled={item.quantity <= (isWeighted ? 0.1 : 1)}>
            <Minus className="h-4 w-4" />
          </Button>
          <Input
            ref={qtyRef}
            type="number"
            step={isWeighted ? "0.01" : "1"}
            className="h-8 w-16 text-center"
            value={item.quantity}
            onChange={(e) => handleQuantityChange(e.target.value)}
            onBlur={(e) => { if (e.target.value === '' || parseFloat(e.target.value) <= 0) handleQuantityChange('1') }}
          />
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={increment} disabled={!!item.packId && item.quantity >= item.stock}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <p className="min-w-0 truncate text-end font-semibold tabular-nums">{formatCurrency(lineTotal(item.price, item.quantity))}</p>
      </div>
    </div>
  );
}

    