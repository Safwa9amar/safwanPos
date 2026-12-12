"use client";

import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { memo, useRef } from "react";
import { FadeImage as Image } from "@/components/ui/fade-image";
import type { Product } from "@/types";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Boxes, Package, ShoppingCart, Star, Weight } from "lucide-react";
import { cn } from "@/lib/utils";
import { getStockLevel } from "@/app/inventory/stock-level";
import { useValueChange } from "@/hooks/use-value-change";
import { popEl, ringEl } from "@/lib/motion-fx";

interface ProductCardProps {
    product: Product;
    onProductSelect: (product: Product) => void;
    /** Units of this product already in the carts: the tile shows what is left on the shelf. */
    inCart?: number;
    /** Owner / manager only: a star on the tile pins it to the favourites row (absent = no star). */
    onTogglePin?: (product: Product) => void;
    pinned?: boolean;
    /** Given only for a product that has a carton: a small button on the tile adds one carton as its own line. */
    onAddCarton?: (product: Product) => void;
}

function ProductCardComponent({ product, onProductSelect, inCart = 0, onTogglePin, pinned = false, onAddCarton }: ProductCardProps) {
    const { formatCurrency } = useCurrency();
    // The in-cart counter pops when its number changes (the stock figure stays calm).
    const badgeRef = useRef<HTMLDivElement>(null);
    // Adding to the cart also gives the tile itself one brief ring (no flying to the cart; the till stays calm).
    const tileRef = useRef<HTMLButtonElement>(null);
    useValueChange(inCart, (prev, next) => {
        popEl(badgeRef.current);
        if (next > prev) ringEl(tileRef.current);
    });
    const { t } = useTranslation("translation");
    // What is left once the carts are counted: 10 in stock with 1 in the cart reads 9, and goes back to 10
    // when the line is removed. The badges follow the same figure.
    const left = Math.round((product.stock - inCart) * 1000) / 1000;
    const stockLevel = getStockLevel({ stock: left, minStock: product.minStock });
    const isOutOfStock = stockLevel === 'out';
    // Still sellable, but the shop should reorder — a different badge from
    // "out of stock", and the tile stays enabled.
    const isLowStock = stockLevel === 'low';
    const isWeighted = isWeightedUnit(product.unit);

    return (
        <div className="relative">
        {/*
         * A real <button>, not a clickable <div>.
         *
         * This puts the tile in the tab order, gives it a focus ring and Enter
         * and Space activation for free, announces it to screen readers, and
         * lets `disabled` express out-of-stock instead of a CSS class that only
         * looks unavailable while remaining clickable. (Out-of-stock tiles stay enabled: the till can oversell.)
         */}
        <button
            ref={tileRef}
            type="button"
            onClick={() => onProductSelect(product)}
            aria-label={`${product.name}, ${formatCurrency(product.price)}`}
            className={cn(
                "press block h-full w-full text-start rounded-lg transition-all [--press-scale:0.98]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                // Out of stock is only a hint: the till may sell past zero.
                isOutOfStock
                    ? "opacity-70 cursor-pointer hover:shadow-lg hover:-translate-y-1"
                    : "cursor-pointer hover:shadow-lg hover:-translate-y-1"
            )}
        >
            <Card className="overflow-hidden flex flex-col h-full">
                <CardHeader className="p-0 relative h-32">
                    {product.image ? (
                        <Image
                            src={product.image}
                            alt=""
                            fill
                            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
                            className="object-cover"
                        />
                    ) : (
                        <div className="w-full h-full bg-muted flex items-center justify-center">
                            <Package className="w-12 h-12 text-muted-foreground" />
                        </div>
                    )}
                    {isOutOfStock && (
                        <Badge variant="destructive" className="absolute end-2 top-2 whitespace-nowrap">
                            {t('pos.outOfStock')}
                        </Badge>
                    )}
                    {isLowStock && (
                        <Badge
                            variant="outline"
                            className="absolute top-2 end-2 gap-1 border-amber-500 bg-amber-500/90 text-white"
                        >
                            <AlertTriangle className="h-3 w-3" />
                            {t('pos.lowStock')}
                        </Badge>
                    )}
                    {inCart > 0 && (
                        <Badge ref={badgeRef} pop className="absolute bottom-2 end-2 gap-1 whitespace-nowrap tabular-nums shadow">
                            <ShoppingCart className="h-3 w-3" />
                            {inCart}
                        </Badge>
                    )}
                    {isWeighted && !isOutOfStock && (
                        <Badge variant="secondary" className="absolute top-2 start-2 flex items-center gap-1">
                            <Weight className="h-3 w-3"/>
                            <span>{product.unit}</span>
                        </Badge>
                    )}
                </CardHeader>
                <CardContent className="p-3 flex-grow">
                    <p className="line-clamp-2 break-words text-sm font-semibold leading-tight" title={product.name}>{product.name}</p>
                </CardContent>
                <CardFooter className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 p-3 pt-0">
                    <span className="whitespace-nowrap text-sm font-bold tabular-nums">{formatCurrency(product.price)}</span>
                    <span className={cn("whitespace-nowrap text-xs tabular-nums", inCart > 0 ? "font-semibold text-primary" : "text-muted-foreground")}>
                        {t('pos.inStock', { count: left })}
                    </span>
                </CardFooter>
            </Card>
        </button>
        {onTogglePin && (
            <button
                type="button"
                onClick={() => onTogglePin(product)}
                aria-pressed={pinned}
                aria-label={pinned ? t('pos.favorites.unpin') : t('pos.favorites.pin')}
                title={pinned ? t('pos.favorites.unpin') : t('pos.favorites.pin')}
                className="absolute start-1.5 top-[5.75rem] z-10 grid h-7 w-7 place-items-center rounded-full bg-background/90 text-muted-foreground shadow hover:text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <Star className={cn("h-4 w-4", pinned && "fill-amber-400 text-amber-500")} />
            </button>
        )}
        {onAddCarton && (
            <button
                type="button"
                onClick={() => onAddCarton(product)}
                aria-label={t('pos.carton.addAria', { name: product.name })}
                title={t('pos.carton.add')}
                className={cn("absolute top-[5.75rem] z-10 grid h-7 w-7 place-items-center rounded-full bg-background/90 text-muted-foreground shadow hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", onTogglePin ? "start-10" : "start-1.5")}
            >
                <Boxes className="h-4 w-4" />
            </button>
        )}
        </div>
    );
}

/**
 * Memoised: the POS search box re-renders the grid on every keystroke, and
 * without this every card in the catalogue re-rendered with it.
 */
export const ProductCard = memo(ProductCardComponent);
