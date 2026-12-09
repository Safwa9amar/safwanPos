"use client";

import { trackFeature } from "@/lib/usage";
import { useState, useEffect, useRef } from 'react';
import type { Product } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from 'react-i18next';
import { Loader2, Weight } from 'lucide-react';
import { SALE_LIMITS } from '@/lib/offline/sale';
import { useCurrency } from '@/hooks/use-currency';
import { amountForQuantity, isValidQuantity, parseAmount, parseWeight, quantityForAmount, toFieldText } from '@/lib/weigh';

interface WeightInputDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    product: Product | null;
    onConfirm: (product: Product, weight: number) => void;
}

/** Sells a weighed product by quantity or by money amount: typing one fills the other from the till price. */
export function WeightInputDialog({ isOpen, onOpenChange, product, onConfirm }: WeightInputDialogProps) {
    const { t } = useTranslation();
    const { formatCurrency } = useCurrency();
    const [weight, setWeight] = useState('');
    const [amount, setAmount] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const byAmount = useRef(false);

    useEffect(() => {
        if (isOpen) {
            setWeight('');
            setAmount('');
            setTimeout(() => {
                inputRef.current?.focus();
            }, 100); // Small delay to allow dialog to animate in
        }
    }, [isOpen]);

    if (!product) return null;

    const price = Number(product.price) || 0;
    const hasPrice = price > 0;
    const quantity = parseWeight(weight);
    // What will really be charged: the line total of the 3-decimal quantity, which can differ from a typed amount by a few centimes.
    const charged = quantity !== null && hasPrice ? amountForQuantity(price, quantity) : null;

    const onWeightChange = (raw: string) => {
        byAmount.current = false;
        setWeight(raw);
        const q = parseWeight(raw);
        setAmount(q !== null && hasPrice ? toFieldText(amountForQuantity(price, q), 2) : '');
    };

    const onAmountChange = (raw: string) => {
        byAmount.current = true;
        setAmount(raw);
        const a = parseAmount(raw);
        const q = a !== null ? quantityForAmount(price, a) : null;
        setWeight(q !== null && isValidQuantity(q) ? toFieldText(q, 3) : q !== null ? String(q) : '');
    };

    const rangeError = weight !== '' && quantity === null;

    const handleConfirm = () => {
        if (quantity !== null) {
            setIsLoading(true);
            trackFeature(byAmount.current ? 'weighed.by_amount' : 'weighed.by_quantity');
            onConfirm(product, quantity);
            setIsLoading(false);
            onOpenChange(false);
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Weight /> {t('pos.weigh.title', { name: product.name })}
                    </DialogTitle>
                    <DialogDescription>
                        {t('pos.weigh.description', { unit: product.unit, price: formatCurrency(price) })}
                    </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-3 py-4">
                    <div className="space-y-2">
                        <Label htmlFor="weight">{t('pos.weigh.quantity', { unit: product.unit })}</Label>
                        <Input
                            ref={inputRef}
                            id="weight"
                            type="number"
                            inputMode="decimal"
                            dir="ltr"
                            step="0.001"
                            min={SALE_LIMITS.minQuantity}
                            max={SALE_LIMITS.maxQuantity}
                            value={weight}
                            onChange={(e) => onWeightChange(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleConfirm(); }}
                            placeholder={t('pos.weigh.quantityPlaceholder')}
                            className="tabular-nums"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="weight-amount">{t('pos.weigh.amount')}</Label>
                        <Input
                            id="weight-amount"
                            type="number"
                            inputMode="decimal"
                            dir="ltr"
                            step="0.01"
                            min="0"
                            value={amount}
                            disabled={!hasPrice}
                            onChange={(e) => onAmountChange(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleConfirm(); }}
                            placeholder={t('pos.weigh.amountPlaceholder')}
                            className="tabular-nums"
                        />
                    </div>
                    {!hasPrice && <p className="col-span-2 text-sm text-muted-foreground">{t('pos.weigh.noPrice')}</p>}
                    {rangeError && (
                        <p className="col-span-2 text-sm text-destructive" role="alert">{t('pos.quantityRange', { min: SALE_LIMITS.minQuantity, max: SALE_LIMITS.maxQuantity })}</p>
                    )}
                    {charged !== null && (
                        <div className="col-span-2 flex items-center justify-between gap-3 rounded-xl bg-primary/5 px-4 py-3" role="status">
                            <span className="text-sm text-muted-foreground">{t('pos.weigh.charged')}</span>
                            <span className="whitespace-nowrap text-2xl font-extrabold tabular-nums text-primary">{formatCurrency(charged)}</span>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                        {t('pos.cancelButton')}
                    </Button>
                    <Button onClick={handleConfirm} disabled={isLoading || quantity === null}>
                        {isLoading && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                        {t('pos.weigh.add')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
