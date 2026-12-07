
"use client";

import { useState } from "react";
import type { ProductOption } from "@/lib/blink/types/suppliers";
import { useTranslation } from "react-i18next";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ChevronsUpDown, Trash2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { PriceMargin } from "../inventory/price-margin";
import { useProductSearch } from "../suppliers/use-product-search";

export type POItem = {
    productId: string;
    name: string;
    quantity: number | string;
    costPrice: number | string;
    /** Optional new till price, applied to the product on save. */
    newPosPrice: number | string;
    /** Optional expiry of this arrival (YYYY-MM-DD). */
    expiry: string;
};

interface DirectPurchaseFormProps {
    products: ProductOption[];
    items: POItem[];
    setItems: React.Dispatch<React.SetStateAction<POItem[]>>;
}

export function DirectPurchaseForm({ products, items, setItems }: DirectPurchaseFormProps) {
    const { t } = useTranslation();
    const { formatCurrency } = useCurrency();
    const [open, setOpen] = useState(false);
    const { query, setQuery, results } = useProductSearch(products);
    
    const handleSelectProduct = (productId: string) => {
        const product = results.find(p => p.id === productId) ?? products.find(p => p.id === productId);
        if (product && !items.some(item => item.productId === productId)) {
            setItems(prev => [...prev, {
                productId: product.id,
                name: product.name,
                quantity: 1,
                // Last known cost of the Blink product (the operator confirms what
                // was actually paid for this purchase).
                costPrice: product.costPrice ?? 0,
                newPosPrice: '',
                expiry: '',
            }]);
        }
        setOpen(false);
    };

    const handleUpdateItem = (productId: string, field: 'quantity' | 'costPrice' | 'newPosPrice', value: string) => {
        const numValue = parseFloat(value);
        if (isNaN(numValue) && value !== '') return;

        setItems(prev => prev.map(item =>
            item.productId === productId
                ? { ...item, [field]: value === '' ? '' : Math.max(0, numValue) }
                : item
        ));
    };

    const handleExpiry = (productId: string, value: string) => {
        setItems(prev => prev.map(item => item.productId === productId ? { ...item, expiry: value } : item));
    };
    
    const handleRemoveItem = (productId: string) => {
        setItems(prev => prev.filter(item => item.productId !== productId));
    };

    const totalCost = items.reduce((sum, item) => sum + (Number(item.costPrice) * Number(item.quantity)), 0);

    return (
        <div className="space-y-4">
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between">
                        {t('po.addProduct')}
                        <ChevronsUpDown className="ms-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                    <Command shouldFilter={false}>
                        <CommandInput placeholder={t('po.searchProducts')} value={query} onValueChange={setQuery} />
                        <CommandList>
                            <CommandEmpty>{t('po.noProductsFound')}</CommandEmpty>
                            <CommandGroup >
                                {results.map((product) => (
                                    <CommandItem
                                        key={product.id}
                                        value={product.id}
                                        onSelect={() => handleSelectProduct(product.id)}
                                        disabled={items.some(item => item.productId === product.id)}
                                    >
                                        {product.name}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>

            {items.length === 0 ? (
                <div className="empty-text text-center text-muted-foreground py-12 border-dashed border-2 rounded-lg">
                    <p>{t('po.noProducts')}</p>
                </div>
            ) : (
                <>
                <ul className="space-y-3 md:hidden">
                    {items.map(item => (
                        <li key={item.productId} className="min-w-0 space-y-3 rounded-lg border p-3">
                            <div className="flex items-start justify-between gap-2">
                                <p className="min-w-0 break-words font-medium">{item.name}</p>
                                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-destructive" onClick={() => handleRemoveItem(item.productId)}>
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1 text-xs text-muted-foreground">
                                    <span>{t('po.quantity')}</span>
                                    <Input type="number" step="any" value={item.quantity} onChange={e => handleUpdateItem(item.productId, 'quantity', e.target.value)} className="h-9 text-sm text-foreground" />
                                </label>
                                <label className="space-y-1 text-xs text-muted-foreground">
                                    <span>{t('po.costPrice')}</span>
                                    <Input type="number" step="0.01" value={item.costPrice} onChange={e => handleUpdateItem(item.productId, 'costPrice', e.target.value)} className="h-9 text-sm text-foreground" />
                                </label>
                                <label className="space-y-1 text-xs text-muted-foreground">
                                    <span>{t('purchases.newTillPrice')}</span>
                                    <Input type="number" step="0.01" min="0" value={item.newPosPrice} onChange={e => handleUpdateItem(item.productId, 'newPosPrice', e.target.value)} className="h-9 text-sm text-foreground" />
                                </label>
                                <label className="space-y-1 text-xs text-muted-foreground">
                                    <span>{t('purchases.expiry')}</span>
                                    <Input type="date" value={item.expiry} onChange={e => handleExpiry(item.productId, e.target.value)} className="h-9 text-sm text-foreground" />
                                </label>
                            </div>
                            {Number(item.newPosPrice) > 0 && (
                                <PriceMargin price={Number(item.newPosPrice)} cost={Number(item.costPrice) > 0 ? Number(item.costPrice) : null} />
                            )}
                            <div className="flex items-center justify-between border-t pt-2 text-sm">
                                <span className="text-muted-foreground">{t('po.total')}</span>
                                <span className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(Number(item.quantity) * Number(item.costPrice))}</span>
                            </div>
                        </li>
                    ))}
                    <li className="flex items-center justify-between gap-3 px-1 font-bold">
                        <span>{t('po.totalCost')}</span>
                        <span className="whitespace-nowrap tabular-nums">{formatCurrency(totalCost)}</span>
                    </li>
                </ul>
                <div className="hidden md:block">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t('po.item')}</TableHead>
                            <TableHead className="w-24">{t('po.quantity')}</TableHead>
                            <TableHead className="w-56">{t('po.costPrice')} · {t('purchases.newTillPrice')} · {t('purchases.expiry')}</TableHead>
                            <TableHead className="w-32 text-end">{t('po.total')}</TableHead>
                            <TableHead className="w-12"></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {items.map(item => (
                            <TableRow key={item.productId}>
                                <TableCell className="font-medium">{item.name}</TableCell>
                                <TableCell>
                                    <Input
                                        type="number"
                                        step="any"
                                        value={item.quantity}
                                        onChange={e => handleUpdateItem(item.productId, 'quantity', e.target.value)}
                                        className="h-8"
                                    />
                                </TableCell>
                                <TableCell>
                                    <div className="flex flex-col gap-2">
                                     <Input
                                        type="number"
                                        step="0.01"
                                        value={item.costPrice}
                                        onChange={e => handleUpdateItem(item.productId, 'costPrice', e.target.value)}
                                        className="h-8"
                                    />
                                     <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        placeholder={t('purchases.newTillPrice')}
                                        aria-label={t('purchases.newTillPrice')}
                                        value={item.newPosPrice}
                                        onChange={e => handleUpdateItem(item.productId, 'newPosPrice', e.target.value)}
                                        className="h-8"
                                    />
                                    {Number(item.newPosPrice) > 0 && (
                                        <PriceMargin price={Number(item.newPosPrice)} cost={Number(item.costPrice) > 0 ? Number(item.costPrice) : null} />
                                    )}
                                     <Input
                                        type="date"
                                        aria-label={t('purchases.expiry')}
                                        title={t('purchases.expiry')}
                                        value={item.expiry}
                                        onChange={e => handleExpiry(item.productId, e.target.value)}
                                        className="h-8"
                                    />
                                    </div>
                                </TableCell>
                                <TableCell className="text-end">
                                    {formatCurrency(Number(item.quantity) * Number(item.costPrice))}
                                </TableCell>
                                <TableCell>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleRemoveItem(item.productId)}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                    <TableFooter>
                        <TableRow>
                            <TableCell colSpan={3} className="text-end font-bold">{t('po.totalCost')}</TableCell>
                            <TableCell className="text-end font-bold">{formatCurrency(totalCost)}</TableCell>
                            <TableCell></TableCell>
                        </TableRow>
                    </TableFooter>
                </Table>
                </div>
                </>
            )}
        </div>
    );
}
