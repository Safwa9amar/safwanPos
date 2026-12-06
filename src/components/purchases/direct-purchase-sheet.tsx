
"use client";

import { useState } from "react";
import type { ProductOption } from "@/lib/blink/types/suppliers";
import { useTranslation } from "react-i18next";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { failureText } from "@/components/suppliers/failure-text";
import { useSupplierOps } from "@/hooks/use-supplier-ops";
import { DirectPurchaseForm, POItem } from "./direct-purchase-form";
import { Loader2 } from "lucide-react";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

interface DirectPurchaseSheetProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    products: ProductOption[];
}

export function DirectPurchaseSheet({ isOpen, onOpenChange, products }: DirectPurchaseSheetProps) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const ops = useSupplierOps();
    const [items, setItems] = useState<POItem[]>([]);
    const [storeName, setStoreName] = useState('');
    const [notes, setNotes] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    const handleSave = async () => {
        if (items.length === 0) {
            toast({
                variant: 'destructive',
                title: 'Empty Purchase',
                description: 'Please add products to the purchase log.'
            });
            return;
        }

        setIsSaving(true);
        const result = ops
            ? await ops.createDirectPurchase({
                items: items.map(i => ({ productId: i.productId, quantity: Number(i.quantity), costPrice: Number(i.costPrice), newPosPrice: Number(i.newPosPrice) > 0 ? Number(i.newPosPrice) : undefined, expiryDate: i.expiry || undefined })),
                storeName,
                notes,
            })
            : ({ success: false, code: "not_ready" } as never);
        setIsSaving(false);

        if (result.success) {
            toast({
                title: t("suppliers.local.toast.purchaseLogged"),
                description: t("suppliers.local.toast.purchaseLoggedDesc")
            });
            handleClose();
        } else {
            toast({
                variant: "destructive",
                title: t("suppliers.local.toast.purchaseFailed"),
                description: failureText(t as never, result)
            });
        }
    };
    
    const handleClose = () => {
        setItems([]);
        setStoreName('');
        setNotes('');
        onOpenChange(false);
    }

    return (
        <Sheet open={isOpen} onOpenChange={handleClose}>
            <SheetContent className="flex w-full flex-col sm:max-w-2xl">
                <SheetHeader>
                    <SheetTitle>{t('purchases.log_purchase')}</SheetTitle>
                    <SheetDescription>{t('purchases.log_purchase_desc')}</SheetDescription>
                </SheetHeader>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="storeName">{t('purchases.store_name')}</Label>
                            <Input id="storeName" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g., Local Market" />
                        </div>
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="notes">{t('purchases.notes')}</Label>
                        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('purchases.notes_placeholder')} />
                    </div>
                    <DirectPurchaseForm
                        products={products}
                        items={items}
                        setItems={setItems}
                    />
                </div>
                <SheetFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={handleClose} disabled={isSaving}>{t('pos.cancelButton')}</Button>
                    <Button onClick={handleSave} disabled={isSaving}>
                        {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                        {t('purchases.log_and_update_stock')}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
