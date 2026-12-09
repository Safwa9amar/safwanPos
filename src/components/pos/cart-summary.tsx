
"use client";

import Image from 'next/image';
import { useMultiCart } from '@/hooks/use-multi-cart';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { CartItem as CartItemType } from '@/types';
import { CartItem } from './cart-item';
import { useTranslation } from '@/hooks/use-translation';
import { useCurrency } from '@/hooks/use-currency';
import { useTillSettings } from '@/hooks/use-till-settings';
import { AnimatePresence, motion } from 'framer-motion';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { useMotionEnabled } from '@/hooks/use-motion-enabled';
import { useValueChange } from '@/hooks/use-value-change';
import { fadeSwapEl } from '@/lib/motion-fx';
import { useRef } from 'react';
import { lineKey } from '@/lib/carton';

export function CartSummary({ cart }: { cart: ReturnType<typeof useMultiCart> }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const activeCart = cart.activeCart;
  const tillSettings = useTillSettings();
  const motionOn = useMotionEnabled();
  // Picking another cart tab (F1-F9) cross-fades the cart content (~130ms) without remounting it.
  const bodyRef = useRef<HTMLDivElement>(null);
  useValueChange(cart.activeCartIndex, () => fadeSwapEl(bodyRef.current));
  // A line fades and grows in, and collapses out: vertical only, so it reads the same in Arabic.
  const enter = motionOn ? { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const } : { duration: 0 };
  const leave = motionOn ? { duration: 0.16, ease: [0.4, 0, 1, 1] as const } : { duration: 0 };
  
  return (
    <>
      <CardContent className="flex-grow p-0 relative">
        <div ref={bodyRef} className="absolute top-0 start-0 end-0 bottom-0">
          {activeCart.items.length === 0 ? (
            <div className="empty-state flex h-full flex-col items-center justify-center p-6 text-center text-muted-foreground">
              <Image
                src="/images/pos-till-3d.png"
                alt=""
                width={640}
                height={542}
                aria-hidden
                className="mb-3 h-28 w-auto select-none drop-shadow-sm"
              />
              <p className="font-semibold">{t('pos.cartEmpty')}</p>
              <p className="text-sm">{t('pos.scanToBegin')}</p>
            </div>
          ) : (
            // Radix wraps the content in a `display: table` div that grows to fit the
            // widest line; force it to block so a long product name wraps instead of
            // pushing the quantity controls out of the cart.
            <ScrollArea className="h-full [&_[data-radix-scroll-area-viewport]>div]:!block">
              {/* Every line carries the same padding + bottom rule (the last one's rule is transparent), so a line collapsing
                  in or out changes only its own height. The container padding is the old padding minus that 13px. */}
              <div className="px-4 pb-[3px] pt-1 sm:px-6 sm:pb-[11px] sm:pt-3">
                {/* Keyed on the cart: switching carts swaps the lines at once instead of animating one list into another. */}
                <AnimatePresence key={cart.activeCartIndex} initial={false}>
                  {activeCart.items.map((item: CartItemType) => (
                    <motion.div
                      key={lineKey(item)}
                      className="border-b pb-3 pt-3 [&:last-child]:border-transparent"
                      initial={{ height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0, borderBottomWidth: 0, overflow: 'hidden' }}
                      animate={{ height: 'auto', opacity: 1, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, transition: enter, transitionEnd: { overflow: 'visible' } }}
                      exit={{ height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0, borderBottomWidth: 0, overflow: 'hidden', transition: leave }}
                    >
                      <CartItem item={item} cart={cart} tillSettings={tillSettings} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </ScrollArea>
          )}
        </div>
      </CardContent>
      {activeCart.items.length > 0 && (
        <CardFooter className="flex-col items-stretch gap-3 p-4 sm:gap-4 sm:p-6 border-t bg-slate-50/50 dark:bg-card">
            <div className="flex justify-between w-full text-muted-foreground">
              <span>{t('pos.subtotal')}</span>
              <span>{formatCurrency(activeCart.subtotal)}</span>
            </div>
            <Separator />
            <div className="flex w-full flex-wrap items-center justify-between gap-x-3 text-2xl font-bold tabular-nums sm:text-3xl">
              <span className="text-lg font-medium">{t('pos.total')}</span>
              <AnimatedNumber className="text-primary" value={activeCart.totalAmount} format={formatCurrency} />
            </div>
        </CardFooter>
      )}
    </>
  );
}
