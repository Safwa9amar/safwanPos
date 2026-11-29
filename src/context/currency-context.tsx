"use client";

import i18n from '@/lib/i18n';
import { MONEY_SCALE, currencyLabel, formatMoney, formatNumber, toLocaleTag } from '@/lib/money';
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';

type Currency = 'USD' | 'DZD';

interface CurrencyContextType {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export const useCurrency = () => {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }

  const formatCurrency = (value: number, options?: Intl.NumberFormatOptions) => {
    // DZD is the shop currency and is always shown as "Da" ("دج" in Arabic),
    // locale-aware — see `formatMoney` in src/lib/money.ts.
    if (context.currency === 'DZD') {
      if (!options) return formatMoney(value, i18n.language);
      const max = options.maximumFractionDigits ?? Math.max(options.minimumFractionDigits ?? 0, MONEY_SCALE);
      const digits = options.notation === 'compact'
        ? options
        : {
            ...options,
            minimumFractionDigits: options.minimumFractionDigits ?? Math.min(MONEY_SCALE, max),
            maximumFractionDigits: max,
          };
      return `${formatNumber(value, i18n.language, digits)} ${currencyLabel(i18n.language)}`;
    }

    const formatter = new Intl.NumberFormat(toLocaleTag(i18n.language), {
      style: 'currency',
      currency: context.currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      ...options,
    });
    return formatter.format(value);
  };

  return { ...context, formatCurrency };
};

export const CurrencyProvider = ({ children }: { children: ReactNode }) => {
  const [currency, setCurrency] = useState<Currency>('DZD');

  useEffect(() => {
    const storedCurrency = localStorage.getItem('currency') as Currency;
    if (storedCurrency && ['USD', 'DZD'].includes(storedCurrency)) {
      setCurrency(storedCurrency);
    }
  }, []);

  const handleSetCurrency = (newCurrency: Currency) => {
    setCurrency(newCurrency);
    localStorage.setItem('currency', newCurrency);
  };

  const contextValue = {
    currency,
    setCurrency: handleSetCurrency,
  };

  return (
    <CurrencyContext.Provider value={contextValue}>
      {children}
    </CurrencyContext.Provider>
  );
};
