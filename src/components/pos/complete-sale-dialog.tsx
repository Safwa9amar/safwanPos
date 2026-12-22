

"use client";

import { ShortcutHint } from '@/components/shell/shortcut-hint';
import { useRef, useState } from 'react';
import { useMultiCart } from '@/hooks/use-multi-cart';
import { cashSuggestions, clampDiscount, resolveAmountPaid, splitCreditPayment } from '@/lib/cart-math';
import { cn } from '@/lib/utils';
import { roundMoney } from '@/lib/money';
import { DEFAULT_CREDIT_TERM_DAYS, defaultDueDate, toDateInputValue } from '@/lib/debt-aging';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Keyboard, CreditCard, Loader2, Banknote, User, Percent, AlertTriangle, ChevronsUpDown, Printer, Check } from 'lucide-react';
import { useTranslation } from '@/hooks/use-translation';
import { useCurrency } from '@/hooks/use-currency';
import { usePrintSettings } from '@/lib/print';
import { useShortcut } from '@/hooks/use-shortcuts';
import type { Customer } from "@/lib/blink/types/customers";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from '../ui/label';
import { Input } from '../ui/input';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, CommandGroup } from '../ui/command';
import { numpadController, useMobileOs, useNumpadSnapshot } from '@/components/numpad';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { AnimatedNumber } from '@/components/ui/animated-number';

type PaymentType = "CASH" | "CARD" | "CREDIT";

interface CompleteSaleDialogProps {
    /** `print`: print the receipt after saving. Resolves `true` when the sale was saved. */
    onConfirm: (paymentType: PaymentType, customerId?: string, amountPaid?: number, discount?: number, dueDate?: string, print?: boolean, oldDebtPaid?: number) => Promise<boolean | unknown> | void;
    cart: ReturnType<typeof useMultiCart>;
    isCompleting: boolean;
    customers: Customer[];
    /** Called once the sale is saved (not before), with the change to hand back: it drives the brief "done" moment. */
    onSaleRecorded?: (change: number) => void;
    /** Raise this counter to open the dialog from outside (the quick sell from the search palette). 0 = never asked. */
    openRequest?: number;
    /** No button of its own: something else opens it through `openRequest` (the phone's mini-cart). */
    hideTrigger?: boolean;
}

export function CompleteSaleDialog({ onConfirm, cart, isCompleting, customers, onSaleRecorded, openRequest = 0, hideTrigger = false }: CompleteSaleDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const activeCart = cart.activeCart;
  
  const [open, setOpen] = useState(false);
  // An outside request opens it once per count (state adjusted during render, not in an effect).
  const [seenRequest, setSeenRequest] = useState(openRequest);
  if (openRequest !== seenRequest) {
    setSeenRequest(openRequest);
    if (openRequest > 0 && !open) setOpen(true);
  }
  // The on-screen number pad (touch tills): drawn beside the fields when open; the keyboard button in the header opens it by hand.
  const mobileOs = useMobileOs();
  const pad = useNumpadSnapshot();
  const hostRef = useRef<HTMLDivElement>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [amountPaid, setAmountPaid] = useState<number | string>('');
  const [discount, setDiscount] = useState<number | string>('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  // Defaults to the standard credit term so the usual case needs no typing.
  const [dueDate, setDueDate] = useState(() => toDateInputValue(defaultDueDate(new Date())));
  // One-tap due dates, worked out once when the till screen loads.
  const [dueOptions] = useState(() => [7, 15, DEFAULT_CREDIT_TERM_DAYS].map((days) => ({ days, value: toDateInputValue(new Date(Date.now() + days * 86_400_000)) })));

  // Clamped so a mistyped discount cannot produce a negative total.
  const discountValue = clampDiscount(discount, activeCart.totalAmount);
  const totalAfterDiscount = activeCart.totalAmount - discountValue;

  // Same arithmetic the server will apply, so the preview cannot disagree with
  // what is actually recorded.
  const payment = resolveAmountPaid(paymentType, amountPaid, totalAfterDiscount);
  // A credit sale: what is handed over beyond the sale pays the customer's old balance; past that it is change.
  const split = splitCreditPayment(amountPaid, totalAfterDiscount, selectedCustomer?.balance ?? 0);
  const oldDebtPaid = paymentType === 'CREDIT' && selectedCustomer ? split.oldDebtPaid : 0;
  const changeDue = paymentType === 'CASH' ? payment.change : paymentType === 'CREDIT' && selectedCustomer ? split.change : 0;
  // Cash typed below the total: tell the cashier how much is missing (the sale is still recorded as paid in full).
  const tendered = Number(amountPaid);
  const short = paymentType === 'CASH' && amountPaid !== '' && Number.isFinite(tendered) && tendered < roundMoney(totalAfterDiscount) ? roundMoney(totalAfterDiscount - tendered) : 0;

  // Enter does what this till usually does: print when the device is set to print receipts by itself.
  const { settings: printSettings } = usePrintSettings();
  const printByDefault = printSettings.autoPrint;

  const confirm = async (print: boolean) => {
    const changeGiven = changeDue;
    const saved = await onConfirm(
      paymentType,
      selectedCustomer?.id,
      payment.amountPaid,
      discountValue,
      paymentType === 'CREDIT' && dueDate ? dueDate : undefined,
      print,
      oldDebtPaid
    );
    // Without a receipt the till stays on screen, so the dialog must close itself.
    if (saved === true) {
      handleOpenChange(false);
      onSaleRecorded?.(changeGiven);
    }
  };

  const togglePad = () => {
    if (pad.open) {
      numpadController.close();
      return;
    }
    const host = hostRef.current;
    const target = host?.querySelector<HTMLInputElement>('#cash-paid') ?? host?.querySelector<HTMLInputElement>('#credit-paid') ?? host?.querySelector<HTMLInputElement>('#discount');
    if (!target) return;
    target.focus({ preventScroll: true });
    numpadController.open(target);
  };

  const handleConfirm = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (blocked) return;
    void confirm(printByDefault);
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
  const newBalance = selectedCustomer ? roundMoney(roundMoney(selectedCustomer.balance) + debt - oldDebtPaid) : 0;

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

  const blocked = isCompleting || (paymentType === 'CREDIT' && !selectedCustomer) || exceedsCreditLimit;

  // Settings > Keyboard shortcuts: open the payment from the till, then finish it either way without the mouse.
  useShortcut("till_pay", () => {
    if (activeCart.items.length > 0 && !isCompleting) setOpen(true);
  }, !open);
  useShortcut("pay_confirm", () => {
    if (!blocked) void confirm(false);
  }, open);
  useShortcut("pay_confirm_print", () => {
    if (!blocked) void confirm(true);
  }, open);
  // Choosing the method by key clears the amount, like clicking it does.
  const pick = (type: PaymentType) => {
    setPaymentType(type);
    setAmountPaid('');
  };
  useShortcut("pay_cash", () => pick('CASH'), open);
  useShortcut("pay_card", () => pick('CARD'), open);
  useShortcut("pay_credit", () => pick('CREDIT'), open);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {!hideTrigger && (
      <DialogTrigger asChild>
        <Button className="w-full shadow-lg lg:shadow-none" size="lg" disabled={activeCart.items.length === 0 || isCompleting}>
          <CreditCard className="me-2 h-5 w-5" />
          {isCompleting ? t('pos.processing') : t('pos.completeSaleButton')}
          <ShortcutHint id="till_pay" tone="onPrimary" className="ms-2" />
        </Button>
      </DialogTrigger>
      )}
      <DialogContent className={cn("gap-0 p-0", pad.inSlot ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <form onSubmit={handleConfirm} className="flex max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] flex-col">
        <DialogHeader className="px-5 pb-3 pt-5 sm:px-6">
          <div className="flex items-center justify-between gap-2 pe-8">
            <DialogTitle>{t('pos.confirmSaleTitle')}</DialogTitle>
            {mobileOs === false && (
              <button
                type="button"
                title={t('numpad.title')}
                aria-label={t('numpad.title')}
                aria-pressed={pad.open}
                onPointerDown={(e) => e.preventDefault()}
                onClick={togglePad}
                className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", pad.open && "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}
              >
                <Keyboard className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        </DialogHeader>

        {/* Fields on one side, the number pad (when open) in the slot on the other: stacked below md. */}
        <div ref={hostRef} data-numpad-host className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto px-5 pb-4 data-[numpad-open=true]:md:grid-cols-[minmax(0,1fr)_19rem] sm:px-6">
          <div className="min-w-0 space-y-4">
          {/* What the customer owes, first and biggest. */}
          <div className="rounded-2xl bg-primary/5 p-4">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{t('pos.pay.toPay')}</p>
                <p className="text-xs text-muted-foreground">{t('pos.pay.items', { count: activeCart.items.length })}</p>
              </div>
              <p className="whitespace-nowrap text-3xl font-extrabold tabular-nums text-primary sm:text-4xl">{formatCurrency(totalAfterDiscount)}</p>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-primary/10 pt-3 text-sm">
              <Label htmlFor="discount" className="flex items-center gap-1.5 font-normal text-muted-foreground"><Percent className="h-4 w-4" /> {t('receipt.discount')}</Label>
              <div className="flex items-center gap-2">
                {discountValue > 0 && <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums line-through">{formatCurrency(activeCart.totalAmount)}</span>}
                <Input
                  id="discount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={discount}
                  onChange={e => setDiscount(e.target.value)}
                  className="h-9 w-28 bg-background text-end tabular-nums"
                />
              </div>
            </div>
          </div>

          <Tabs value={paymentType} onValueChange={(value) => { setPaymentType(value as PaymentType); setAmountPaid(''); }} className="w-full">
            <TabsList indicatorClassName="z-20 rounded-xl border-2 border-primary bg-primary/5 shadow-none" className="grid h-auto w-full grid-cols-3 gap-2 bg-transparent p-0">
              {([['CASH', Banknote, 'pos.payment.cash', 'pay_cash'], ['CARD', CreditCard, 'pos.payment.card', 'pay_card'], ['CREDIT', User, 'pos.payment.credit', 'pay_credit']] as const).map(([value, Icon, label, shortcut]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="flex h-auto flex-col gap-1 rounded-xl border bg-card py-3 text-sm sm:flex-row sm:gap-2 sm:py-2.5 font-semibold text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-primary/5 data-[state=active]:text-primary data-[state=active]:shadow-none group-data-[pill=on]/tabs:data-[state=active]:border-border group-data-[pill=on]/tabs:data-[state=active]:bg-card"
                >
                  <Icon className="h-5 w-5" />
                  {t(label)}
                  <ShortcutHint id={shortcut} />
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="CASH" className="space-y-3 pt-4">
              <Label htmlFor="cash-paid">{t('pos.amountTendered')}</Label>
              <Input
                id="cash-paid"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                autoFocus
                placeholder={formatCurrency(totalAfterDiscount)}
                value={amountPaid}
                onChange={e => setAmountPaid(e.target.value)}
                dir="ltr"
                className="h-14 !text-center text-2xl font-bold tabular-nums placeholder:text-center"
              />
              {/* One tap for the usual banknotes. */}
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant={amountPaid === '' ? 'secondary' : 'outline'} className="rounded-full" onClick={() => setAmountPaid('')}>
                  {t('pos.pay.exact')}
                </Button>
                {cashSuggestions(totalAfterDiscount).map((amount) => (
                  <Button key={amount} type="button" size="sm" variant={Number(amountPaid) === amount ? 'secondary' : 'outline'} className="rounded-full tabular-nums" onClick={() => setAmountPaid(String(amount))}>
                    {formatCurrency(amount)}
                  </Button>
                ))}
              </div>
              {short > 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-700 dark:text-amber-400" role="status">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {t('pos.pay.short', { amount: formatCurrency(short) })}
                </div>
              ) : (
                <div className={cn("flex items-center justify-between gap-3 rounded-xl px-4 py-3 transition-colors duration-200", changeDue > 0 ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground")} role="status">
                  <span className="text-sm font-semibold">{changeDue > 0 ? t('pos.pay.changeTitle') : t('pos.pay.noChange')}</span>
                  {changeDue > 0 && <AnimatedNumber className="whitespace-nowrap text-2xl font-extrabold" value={changeDue} format={formatCurrency} />}
                </div>
              )}
            </TabsContent>

            <TabsContent value="CARD" className="pt-4">
              <div className="flex items-center gap-3 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
                <CreditCard className="h-5 w-5 shrink-0" />
                {t('pos.cardFullAmount')}
              </div>
            </TabsContent>

            <TabsContent value="CREDIT" className="space-y-4 pt-4">
              <div className="space-y-2">
                <Label>{t('customers.selectCustomer')}</Label>
                <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={popoverOpen} className={cn("h-12 w-full justify-between", !selectedCustomer && "text-muted-foreground")}>
                      <span className="flex min-w-0 items-center gap-2">
                        <User className="h-4 w-4 shrink-0" />
                        <span className="truncate">{selectedCustomer ? selectedCustomer.name : t('pos.pay.pickCustomer')}</span>
                      </span>
                      <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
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
                              value={`${customer.name} ${customer.phone ?? ''}`}
                              onSelect={() => {
                                setSelectedCustomer(customer);
                                setPopoverOpen(false);
                              }}
                              className="flex items-center justify-between gap-3"
                            >
                              <span className="truncate">{customer.name}</span>
                              {customer.balance > 0 && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t('pos.pay.owes', { amount: formatCurrency(customer.balance) })}</span>}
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
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="credit-paid">{t('pos.depositPaid')}</Label>
                      <Input id="credit-paid" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={amountPaid} onChange={e => setAmountPaid(e.target.value)} className="h-11 tabular-nums" />
                    </div>
                    {debt > 0 && (
                      <div className="space-y-2">
                        <Label htmlFor="credit-due">{t('debts.dueDate')}</Label>
                        <Input id="credit-due" type="date" min={toDateInputValue(new Date())} value={dueDate} onChange={e => setDueDate(e.target.value)} className="h-11" />
                      </div>
                    )}
                  </div>
                  {debt > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {dueOptions.map(({ days, value }) => (
                        <Button key={days} type="button" size="sm" variant={dueDate === value ? 'secondary' : 'outline'} className="rounded-full" onClick={() => setDueDate(value)}>
                          {t('pos.pay.days', { count: days })}
                        </Button>
                      ))}
                    </div>
                  )}
                  <div className="space-y-1.5 rounded-xl border p-3 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">{t('customers.currentBalance')}</span>
                      <span className="tabular-nums">{formatCurrency(selectedCustomer.balance)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">{t('customers.debtFromSale')}</span>
                      <span className="tabular-nums text-destructive">+{formatCurrency(debt)}</span>
                    </div>
                    {oldDebtPaid > 0 && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">{t('pos.pay.oldDebtPaid')}</span>
                        <span className="tabular-nums text-emerald-600 dark:text-emerald-400">-{formatCurrency(oldDebtPaid)}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-3 border-t pt-1.5 text-base font-bold">
                      <span>{t('customers.newBalance')}</span>
                      <span className={cn("tabular-nums", exceedsCreditLimit && 'text-destructive')}>{formatCurrency(newBalance)}</span>
                    </div>
                    {creditLimit !== null && (
                      <div className="flex justify-between gap-3 text-xs">
                        <span className="text-muted-foreground">{t('customers.creditLimit')}</span>
                        <span className="tabular-nums">{formatCurrency(creditLimit)}</span>
                      </div>
                    )}
                  </div>
                  {changeDue > 0 && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-500/10 px-4 py-3 text-emerald-700 dark:text-emerald-400" role="status">
                      <span className="text-sm font-semibold">{t('pos.pay.changeTitle')}</span>
                      <AnimatedNumber className="whitespace-nowrap text-2xl font-extrabold" value={changeDue} format={formatCurrency} />
                    </div>
                  )}
                  {exceedsCreditLimit && creditLimit !== null && (
                    <div className="flex gap-2 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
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
          </div>
          <div data-numpad-slot className="self-start empty:hidden md:sticky md:top-0" />
        </div>

        {/* Always on screen. Two ways to finish: just record the sale, or record it and print the receipt. */}
        <div className="flex flex-wrap items-center gap-2 border-t bg-card px-5 py-4 sm:px-6">
          <Button type="button" variant="ghost" size="lg" className="px-3" onClick={() => handleOpenChange(false)} disabled={isCompleting}>{t('pos.cancelButton')}</Button>
          {(printByDefault ? [false, true] : [true, false]).map((print, i) => {
            const primary = i === 1;
            const Icon = print ? Printer : Check;
            return (
              <Button
                key={String(print)}
                type={primary ? 'submit' : 'button'}
                size="lg"
                variant={primary ? 'default' : 'outline'}
                // The main button never shrinks below its label and amount (less side padding so both fit); a very long amount moves it to its own line, full width.
                className={cn("gap-2", primary ? "min-w-fit flex-1 justify-between px-4" : "min-w-0")}
                disabled={blocked}
                onClick={primary ? undefined : () => void confirm(print)}
              >
                <span className="flex shrink-0 items-center gap-2">
                  {isCompleting && primary ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Icon className="h-4 w-4 shrink-0" />}
                  <span className="whitespace-nowrap">{t(print ? 'pos.pay.confirmPrint' : 'pos.pay.confirm')}</span>
                </span>
                {primary ? (
                  <span className="shrink-0 whitespace-nowrap tabular-nums opacity-90">{formatCurrency(paymentType === 'CREDIT' ? roundMoney(payment.amountPaid + oldDebtPaid) : totalAfterDiscount)}</span>
                ) : (
                  <ShortcutHint id={print ? 'pay_confirm_print' : 'pay_confirm'} />
                )}
              </Button>
            );
          })}
        </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
