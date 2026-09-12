"use client";

import { Product } from "@prisma/client";
import { PackageSearch } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProductWithCategory } from "@/types";
import { ProductCard } from "./product-card";

interface ProductGridProps {
    products: ProductWithCategory[];
    onAddToCart: (product: Product) => void;
}

export function ProductGrid({ products, onAddToCart }: ProductGridProps) {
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 p-4">
            {products.map(product => (
                <ProductCard
                    key={product.id}
                    product={product}
                    onProductSelect={onAddToCart}
                />
            ))}
        </div>
    );
}
