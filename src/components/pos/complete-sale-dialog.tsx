

"use client";

import { useState } from 'react';
import { useMultiCart } from '@/hooks/use-multi-cart';
import { clampDiscount, resolveAmountPaid } from '@/lib/cart-math';
import { roundMoney } from '@/lib/money';
import { DEFAULT_CREDIT_TERM_DAYS, defaultDueDate, toDateInputValue } from '@/lib/debt-aging';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CreditCard, Loader2, Banknote, User, Percent, AlertTriangle } from 'lucide-react';
import { useTranslation } from '@/hooks/use-translation';
import { useCurrency } from '@/hooks/use-currency';
import type { Customer } from "@/lib/blink/types/customers";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from '../ui/label';
import { Input } from '../ui/input';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, CommandGroup } from '../ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Separator } from '../ui/separator';

type PaymentType = "CASH" | "CARD" | "CREDIT";

interface CompleteSaleDialogProps {
    onConfirm: (paymentType: PaymentType, customerId?: string, amountPaid?: number, discount?: number, dueDate?: string) => void;
    cart: ReturnType<typeof useMultiCart>;
    isCompleting: boolean;
    customers: Customer[];
}

export function CompleteSaleDialog({ onConfirm, cart, isCompleting, customers }: CompleteSaleDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const activeCart = cart.activeCart;
  
  const [open, setOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [amountPaid, setAmountPaid] = useState<number | string>('');
  const [discount, setDiscount] = useState<number | string>('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  // Defaults to the standard credit term so the usual case needs no typing.
  const [dueDate, setDueDate] = useState(() => toDateInputValue(defaultDueDate(new Date())));

  // Clamped so a mistyped discount cannot produce a negative total.
  const discountValue = clampDiscount(discount, activeCart.totalAmount);
  const totalAfterDiscount = activeCart.totalAmount - discountValue;

  // Same arithmetic the server will apply, so the preview cannot disagree with
  // what is actually recorded.
  const payment = resolveAmountPaid(paymentType, amountPaid, totalAfterDiscount);
  const changeDue = paymentType === 'CASH' ? payment.change : 0;

  const handleConfirm = (event?: React.FormEvent) => {
    event?.preventDefault();
    onConfirm(
      paymentType,
      selectedCustomer?.id,
      payment.amountPaid,
      discountValue,
      paymentType === 'CREDIT' && dueDate ? dueDate : undefined
    );
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
        // Reset state on close
        setPaymentType('CASH');
        setAmountPaid('');
        setSelectedCustomer(null);
        setDiscount('');
        setDueDate(toDateInputValue(defaultDueDate(new Date())));
    }
    setOpen(isOpen);
  }

  const debt = selectedCustomer ? payment.debt : 0;
  const newBalance = selectedCustomer ? roundMoney(roundMoney(selectedCustomer.balance) + debt) : 0;

  /*
   * The same ceiling the server enforces, previewed here.
   *
   * A null `creditLimit` means no ceiling; 0 means no credit at all, so the
   * two cannot be collapsed with `||`. Rounding both sides to the cent keeps a
   * sale that lands exactly on the limit from being rejected by float residue,
   * and matches the server's sale rules so the dialog can never disagree with it.
   */
  const creditLimit = selectedCustomer?.creditLimit ?? null;
  const exceedsCreditLimit =
    paymentType === 'CREDIT' &&
    selectedCustomer !== null &&
    creditLimit !== null &&
    debt > 0 &&
    newBalance > roundMoney(creditLimit);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="w-full shadow-lg lg:shadow-none" size="lg" disabled={activeCart.items.length === 0 || isCompleting}>
          <CreditCard className="me-2 h-5 w-5" />
          {isCompleting ? t('pos.processing') : t('pos.completeSaleButton')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('pos.confirmSaleTitle')}</DialogTitle>
          <div className="space-y-2 pt-4">
              <div className="flex justify-between items-center text-lg">
                <span className="text-muted-foreground">{t('pos.subtotal')}</span>
                <span className="font-semibold">{formatCurrency(activeCart.totalAmount)}</span>
              </div>
              <div className="flex justify-between items-center text-lg">
                <span className="text-muted-foreground flex items-center gap-2"><Percent className="h-4 w-4"/> {t('receipt.discount')}</span>
                 <Input 
                    id="discount" 
                    type="number" 
                    placeholder="0.00" 
                    value={discount} 
                    onChange={e => setDiscount(e.target.value)}
                    className="h-9 max-w-[120px] text-end"
                />
              </div>
              <Separator />
              <div className="flex justify-between items-center text-3xl">
                <span className="text-muted-foreground">{t('pos.total')}</span>
                <span className="font-bold text-primary">{formatCurrency(totalAfterDiscount)}</span>
              </div>
          </div>
        </DialogHeader>
        
        <form onSubmit={handleConfirm}>
        <Tabs value={paymentType} onValueChange={(value) => setPaymentType(value as PaymentType)} className="w-full">
            <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="CASH"><Banknote className="me-2 h-4 w-4"/>{t('pos.payment.cash')}</TabsTrigger>
                <TabsTrigger value="CARD"><CreditCard className="me-2 h-4 w-4"/>{t('pos.payment.card')}</TabsTrigger>
                <TabsTrigger value="CREDIT"><User className="me-2 h-4 w-4"/>{t('pos.payment.credit')}</TabsTrigger>
            </TabsList>
            <TabsContent value="CASH" className="space-y-4 pt-4">
                <Label htmlFor="cash-paid">{t('pos.amountTendered')}</Label>
                <Input id="cash-paid" type="number" inputMode="decimal" min="0" step="0.01" autoFocus placeholder={formatCurrency(totalAfterDiscount)} value={amountPaid} onChange={e => setAmountPaid(e.target.value)} />
                {changeDue > 0 && (
                  <div className="flex justify-between items-center rounded-md bg-muted px-3 py-2 text-lg">
                    <span className="text-muted-foreground">{t('pos.changeDue')}</span>
                    <span className="font-bold tabular-nums">{formatCurrency(changeDue)}</span>
                  </div>
                )}
            </TabsContent>
            <TabsContent value="CARD" className="pt-4">
                 <p className="text-sm text-muted-foreground">{t('pos.cardFullAmount')}</p>
            </TabsContent>
            <TabsContent value="CREDIT" className="space-y-4 pt-4">
                 <div className="space-y-2">
                    <Label>{t('customers.selectCustomer')}</Label>
                     <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="outline" role="combobox" aria-expanded={popoverOpen} className="w-full justify-between">
                                {selectedCustomer ? selectedCustomer.name : t('customers.selectCustomer')}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                            <Command>
                                <CommandInput placeholder={t('customers.searchCustomer')} />
                                <CommandList>
                                    <CommandEmpty>{t('customers.noCustomersFound')}</CommandEmpty>
                                    <CommandGroup>
                                        {customers.map((customer) => (
                                            <CommandItem
                                                key={customer.id}
                                                value={customer.name}
                                                onSelect={() => {
                                                    setSelectedCustomer(customer);
                                                    setPopoverOpen(false);
                                                }}
                                            >
                                                {customer.name}
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                 </div>
                 {selectedCustomer && (
                     <>
                        <div className="space-y-2">
                            <Label htmlFor="credit-paid">{t('pos.depositPaid')}</Label>
                            <Input id="credit-paid" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={amountPaid} onChange={e => setAmountPaid(e.target.value)} />
                        </div>
                        {debt > 0 && (
                            <div className="space-y-2">
                                <Label htmlFor="credit-due">{t('debts.dueDate')}</Label>
                                <Input id="credit-due" type="date" min={toDateInputValue(new Date())} value={dueDate} onChange={e => setDueDate(e.target.value)} />
                                <p className="text-xs text-muted-foreground">{t('debts.dueDateHint', { days: DEFAULT_CREDIT_TERM_DAYS })}</p>
                            </div>
                        )}
                        <div className="text-sm space-y-1 rounded-md border p-2">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">{t('customers.currentBalance')}</span>
                                <span>{formatCurrency(selectedCustomer.balance)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">{t('customers.debtFromSale')}</span>
                                <span className="text-destructive">+{formatCurrency(debt)}</span>
                            </div>
                            <div className="flex justify-between font-bold">
                                <span>{t('customers.newBalance')}</span>
                                <span className={exceedsCreditLimit ? 'text-destructive' : undefined}>{formatCurrency(newBalance)}</span>
                            </div>
                            {creditLimit !== null && (
                                <div className="flex justify-between">
                                    <span className="text-muted-foreground">{t('customers.creditLimit')}</span>
                                    <span>{formatCurrency(creditLimit)}</span>
                                </div>
                            )}
                        </div>
                        {exceedsCreditLimit && creditLimit !== null && (
                            <div className="flex gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2 text-sm text-destructive">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                <p>
                                    {t('customers.creditLimitExceeded', {
                                        name: selectedCustomer.name,
                                        newBalance: formatCurrency(newBalance),
                                        limit: formatCurrency(creditLimit),
                                    })}
                                </p>
                            </div>
                        )}
                     </>
                 )}
            </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isCompleting}>{t('pos.cancelButton')}</Button>
          <Button type="submit" disabled={isCompleting || (paymentType === 'CREDIT' && !selectedCustomer) || exceedsCreditLimit}>
            {isCompleting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t('pos.confirmAndPrintButton')}
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
