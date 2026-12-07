"use client";

import type { Product } from "@/types";
import { PackageSearch } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProductWithCategory } from "@/types";
import { ProductCard } from "./product-card";

interface ProductGridProps {
    products: ProductWithCategory[];
    onAddToCart: (product: Product) => void;
    /** Units of each product already in the carts. */
    inCarts?: Map<string, number>;
    /** Owner / manager: the star on each tile (undefined = no stars). */
    favoriteIds?: ReadonlySet<string>;
    onTogglePin?: (product: Product) => void;
}

export function ProductGrid({ products, onAddToCart, inCarts, favoriteIds, onTogglePin }: ProductGridProps) {
    const { t } = useTranslation("translation");

    // Previously an empty result rendered an empty grid: searching for a
    // mistyped name gave a blank white area with no explanation.
    if (products.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center gap-2 p-12 text-center text-muted-foreground">
                <PackageSearch className="h-10 w-10" />
                <p className="font-medium">{t('pos.noProductsFound')}</p>
                <p className="text-sm">{t('pos.noProductsFoundHint')}</p>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 p-3">
            {products.map(product => (
                <ProductCard
                    key={product.id}
                    product={product}
                    onProductSelect={onAddToCart}
                    inCart={inCarts?.get(product.id) ?? 0}
                    onTogglePin={onTogglePin}
                    pinned={favoriteIds?.has(product.id) ?? false}
                />
            ))}
        </div>
    );
}
