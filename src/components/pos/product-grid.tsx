"use client";

import type { Product } from "@/types";
import { PackageSearch } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProductWithCategory } from "@/types";
import { ProductCard } from "./product-card";
import { ProductRow } from "./product-row";
import { useEnterOnce } from "@/hooks/use-enter-once";
import { cn } from "@/lib/utils";
import { cartonOf } from "@/lib/carton";

interface ProductGridProps {
    products: ProductWithCategory[];
    onAddToCart: (product: Product) => void;
    /** Units of each product already in the carts. */
    inCarts?: Map<string, number>;
    /** Owner / manager: the star on each tile (undefined = no stars). */
    favoriteIds?: ReadonlySet<string>;
    onTogglePin?: (product: Product) => void;
    /** Adds one carton of a product that has one (the tile shows the button only for those). */
    onAddCarton?: (product: Product) => void;
    /** `list`: one row per product (the till on a phone); no stars there. */
    layout?: "grid" | "list";
}

export function ProductGrid({ products, onAddToCart, inCarts, favoriteIds, onTogglePin, onAddCarton, layout = "grid" }: ProductGridProps) {
    const { t } = useTranslation("translation");
    // The first 12 tiles rise in once when the till opens; typing, scanning or filtering never replays it.
    const entering = useEnterOnce(products.length);

    // Previously an empty result rendered an empty grid: searching for a
    // mistyped name gave a blank white area with no explanation.
    if (products.length === 0) {
        return (
            <div className="empty-state flex flex-col items-center justify-center gap-2 p-12 text-center text-muted-foreground">
                <PackageSearch className="h-10 w-10" />
                <p className="font-medium">{t('pos.noProductsFound')}</p>
                <p className="text-sm">{t('pos.noProductsFoundHint')}</p>
            </div>
        );
    }

    if (layout === "list") {
        return (
            <div className={cn("flex flex-col gap-0.5 p-1", entering && "tile-enter")}>
                {products.map(product => (
                    <ProductRow
                        key={product.id}
                        product={product}
                        onProductSelect={onAddToCart}
                        inCart={inCarts?.get(product.id) ?? 0}
                        onAddCarton={onAddCarton && cartonOf(product) ? onAddCarton : undefined}
                    />
                ))}
            </div>
        );
    }

    return (
        <div className={cn("grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 p-3", entering && "tile-enter")}>
            {products.map(product => (
                <ProductCard
                    key={product.id}
                    product={product}
                    onProductSelect={onAddToCart}
                    inCart={inCarts?.get(product.id) ?? 0}
                    onTogglePin={onTogglePin}
                    pinned={favoriteIds?.has(product.id) ?? false}
                    onAddCarton={onAddCarton && cartonOf(product) ? onAddCarton : undefined}
                />
            ))}
        </div>
    );
}
