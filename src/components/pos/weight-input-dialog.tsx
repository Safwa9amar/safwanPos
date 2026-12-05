
"use client";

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

/** Typed weights are kept to 3 decimals and inside what the server accepts. */
const parseWeight = (raw: string): number | null => {
    const v = Math.round(parseFloat(raw) * 1000) / 1000;
    return Number.isFinite(v) && v >= SALE_LIMITS.minQuantity && v <= SALE_LIMITS.maxQuantity ? v : null;
};

interface WeightInputDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    product: Product | null;
    onConfirm: (product: Product, weight: number) => void;
}

export function WeightInputDialog({ isOpen, onOpenChange, product, onConfirm }: WeightInputDialogProps) {
    const { t } = useTranslation();
    const [weight, setWeight] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen) {
            setWeight('');
            setTimeout(() => {
                inputRef.current?.focus();
            }, 100); // Small delay to allow dialog to animate in
        }
    }, [isOpen]);
    
    if (!product) return null;
    
    const handleConfirm = () => {
        const weightValue = parseWeight(weight);
        if (weightValue !== null) {
            setIsLoading(true);
            onConfirm(product, weightValue);
            setIsLoading(false);
            onOpenChange(false);
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Weight /> Enter Weight for {product.name}
                    </DialogTitle>
                    <DialogDescription>
                        This product is sold by weight. Please enter the quantity in {product.unit}.
                    </DialogDescription>
                </DialogHeader>
                <div className="py-4 space-y-2">
                    <Label htmlFor="weight">Weight ({product.unit})</Label>
                    <Input 
                        ref={inputRef}
                        id="weight"
                        type="number"
                        step="0.001"
                        min={SALE_LIMITS.minQuantity}
                        max={SALE_LIMITS.maxQuantity}
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleConfirm(); }}
                        placeholder="e.g., 0.5"
                    />
                    {weight !== '' && parseWeight(weight) === null && (
                        <p className="text-sm text-destructive" role="alert">{t('pos.quantityRange', { min: SALE_LIMITS.minQuantity, max: SALE_LIMITS.maxQuantity })}</p>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                        {t('pos.cancelButton')}
                    </Button>
                    <Button onClick={handleConfirm} disabled={isLoading || parseWeight(weight) === null}>
                        {isLoading && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                        Add to Cart
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

    