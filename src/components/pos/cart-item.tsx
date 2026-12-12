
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
import { cartonCount, cartonUnits, lineKey } from "@/lib/carton";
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
  const role = useActor();
  // Packs keep their price; everyone else needs the store's permission (owner / manager always).
  const canEditPrice = !item.packId && !item.carton && canChangeLinePrice(role, tillSettings);
  // A carton or a price-level line has its own badge; "changed" is for hand prices only.
  const changed = hasManualPrice(item) && !item.carton && !item.level;
  const key = lineKey(item);
  const carton = item.carton;
  const cartons = cartonCount(item);
  const percent = changed && item.listPrice !== undefined ? discountPercentOf(item.listPrice, item.price) : 0;

  const handleQuantityChange = (newQuantityStr: string) => {
    // A carton line counts cartons: the quantity sent is cartons x units per carton.
    const unitsOf = (n: number) => (carton ? cartonUnits(carton, n) : n);
    const typed = isWeighted ? Math.round(parseFloat(newQuantityStr) * 1000) / 1000 : parseInt(newQuantityStr);
    const newQuantity = carton ? unitsOf(typed) : typed;

    if (isNaN(newQuantity) || newQuantity <= 0) {
        cart.updateQuantity(key, unitsOf(1));
        return;
    }
    // The server refuses a line under 0.001 or over 999999: keep the cart inside those bounds.
    if (newQuantity > MAX_QUANTITY) {
        cart.updateQuantity(key, carton ? cartonUnits(carton, Math.floor(MAX_QUANTITY / carton.qty)) : MAX_QUANTITY);
        toast({ variant: "destructive", title: t('pos.quantityRange', { min: MIN_QUANTITY, max: MAX_QUANTITY }) });
        return;
    }
    if (newQuantity < MIN_QUANTITY) {
        cart.updateQuantity(key, MIN_QUANTITY);
        toast({ variant: "destructive", title: t('pos.quantityRange', { min: MIN_QUANTITY, max: MAX_QUANTITY }) });
        return;
    }

    // Products may be sold past zero (the server warns after the sale); packs stay capped.
    if(item.packId && newQuantity > item.stock) {
        cart.updateQuantity(key, item.stock);
        toast({
          variant: "destructive",
          title: t('cart.stockLimitReachedTitle'),
          description: t('cart.stockLimitReachedDescription', { stock: item.stock, itemName: item.name }),
        });
    } else {
        cart.updateQuantity(key, newQuantity);
    }
  }

  const increment = () => {
    if (!item.packId || item.quantity < item.stock) {
        const step = carton ? carton.qty : isWeighted ? 0.1 : 1;
        const newQuantity = Math.min(MAX_QUANTITY, item.quantity + step);
        // toFixed to avoid floating point issues
        cart.updateQuantity(key, parseFloat(newQuantity.toFixed(3)));
    }
  }

  const decrement = () => {
    const step = carton ? carton.qty : isWeighted ? 0.1 : 1;
    cart.updateQuantity(key, parseFloat((item.quantity - step).toFixed(3)));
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
            {item.level && item.listPrice !== undefined && <s className="whitespace-nowrap tabular-nums">{formatCurrency(item.listPrice)}</s>}
            {carton && (
              <span className="rounded bg-primary/10 px-1.5 text-xs font-semibold text-primary whitespace-nowrap">
                {t('pos.carton.badge', { n: cartons })}
              </span>
            )}
            {item.level && (
              <span className="rounded bg-primary/10 px-1.5 text-xs font-semibold text-primary whitespace-nowrap">
                {t(item.level === 2 ? 'pos.level.badge2' : 'pos.level.badge3')}
              </span>
            )}
            {changed && (
              <span className="rounded bg-primary/10 px-1.5 text-xs font-semibold text-primary whitespace-nowrap">
                {percent > 0 ? <bdi dir="ltr">{`−${percent}%`}</bdi> : t('pos.linePrice.badgeChanged')}
              </span>
            )}
            {canEditPrice && <LinePricePopover item={item} role={role} settings={tillSettings} onApply={(r) => cart.changeLinePrice(key, r)} />}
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
          onClick={() => cart.removeItem(key)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={decrement} disabled={item.quantity <= (carton ? carton.qty : isWeighted ? 0.1 : 1)} aria-label={carton ? t('pos.carton.less') : undefined}>
            <Minus className="h-4 w-4" />
          </Button>
          <Input
            ref={qtyRef}
            type="number"
            step={isWeighted && !carton ? "0.01" : "1"}
            className="h-8 w-16 text-center"
            value={carton ? cartons : item.quantity}
            onChange={(e) => handleQuantityChange(e.target.value)}
            onBlur={(e) => { if (e.target.value === '' || parseFloat(e.target.value) <= 0) handleQuantityChange('1') }}
          />
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={increment} disabled={!!item.packId && item.quantity >= item.stock} aria-label={carton ? t('pos.carton.more') : undefined}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <p className="min-w-0 truncate text-end font-semibold tabular-nums">{formatCurrency(lineTotal(item.price, item.quantity))}</p>
      </div>
    </div>
  );
}

    