import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { isSupportedLanguage, type AppLanguage } from '@/lib/languages';
export { SUPPORTED_LANGUAGES, isSupportedLanguage, type AppLanguage } from '@/lib/languages';

// --- en ---
import authEN from '@/locales/en/auth.json';
import commonEN from '@/locales/en/common.json';
import customersEN from '@/locales/en/customers.json';
import debtsEN from '@/locales/en/debts.json';
import expensesEN from '@/locales/en/expenses.json';
import flexyEN from '@/locales/en/flexy.json';
import homeEN from '@/locales/en/home.json';
import incomeEN from '@/locales/en/income.json';
import inventoryEN from '@/locales/en/inventory.json';
import ordersEN from '@/locales/en/orders.json';
import packsEN from '@/locales/en/packs.json';
import storeEN from '@/locales/en/store.json';
import strategyEN from '@/locales/en/strategy.json';
import storesNSEN from '@/locales/en/stores.json';
import dashboardNSEN from '@/locales/en/dashboard.json';
import ridersNSEN from '@/locales/en/riders.json';
import moneyNSEN from '@/locales/en/money.json';
import accountNSEN from '@/locales/en/account.json';
import pricingNSEN from '@/locales/en/pricing.json';
import printNSEN from '@/locales/en/print.json';
import posEN from '@/locales/en/pos.json';
import purchasesEN from '@/locales/en/purchases.json';
import repairPrintEN from '@/locales/en/repair-print.json';
import repairPurchasesEN from '@/locales/en/repair-purchases.json';
import repairsEN from '@/locales/en/repairs.json';
import searchNSEN from '@/locales/en/search.json';
import reportsEN from '@/locales/en/reports.json';
import settingsEN from '@/locales/en/settings.json';
import sidebarEN from '@/locales/en/sidebar.json';
import backupEN from '@/locales/en/backup.json';
import statsEN from '@/locales/en/stats.json';
import suppliersEN from '@/locales/en/suppliers.json';
import zakatEN from '@/locales/en/zakat.json';
import shortcutsEN from '@/locales/en/shortcuts.json';
import stockCountEN from '@/locales/en/stock-count.json';
import cashEN from '@/locales/en/cash.json';
import onlineEN from '@/locales/en/online.json';
import displayEN from '@/locales/en/display.json';
import invoiceScanEN from '@/locales/en/invoice-scan.json';
import syncEN from '@/locales/en/sync.json';
import offlineEN from '@/locales/en/offline.json';
import supportEN from '@/locales/en/support.json';
import { AREA_RESOURCES } from '@/locales/areas';

// --- fr ---
import authFR from '@/locales/fr/auth.json';
import commonFR from '@/locales/fr/common.json';
import customersFR from '@/locales/fr/customers.json';
import debtsFR from '@/locales/fr/debts.json';
import expensesFR from '@/locales/fr/expenses.json';
import flexyFR from '@/locales/fr/flexy.json';
import homeFR from '@/locales/fr/home.json';
import incomeFR from '@/locales/fr/income.json';
import inventoryFR from '@/locales/fr/inventory.json';
import ordersFR from '@/locales/fr/orders.json';
import packsFR from '@/locales/fr/packs.json';
import storeFR from '@/locales/fr/store.json';
import strategyFR from '@/locales/fr/strategy.json';
import storesNSFR from '@/locales/fr/stores.json';
import dashboardNSFR from '@/locales/fr/dashboard.json';
import ridersNSFR from '@/locales/fr/riders.json';
import moneyNSFR from '@/locales/fr/money.json';
import accountNSFR from '@/locales/fr/account.json';
import pricingNSFR from '@/locales/fr/pricing.json';
import printNSFR from '@/locales/fr/print.json';
import posFR from '@/locales/fr/pos.json';
import purchasesFR from '@/locales/fr/purchases.json';
import repairPrintFR from '@/locales/fr/repair-print.json';
import repairPurchasesFR from '@/locales/fr/repair-purchases.json';
import repairsFR from '@/locales/fr/repairs.json';
import searchNSFR from '@/locales/fr/search.json';
import reportsFR from '@/locales/fr/reports.json';
import settingsFR from '@/locales/fr/settings.json';
import sidebarFR from '@/locales/fr/sidebar.json';
import backupFR from '@/locales/fr/backup.json';
import statsFR from '@/locales/fr/stats.json';
import suppliersFR from '@/locales/fr/suppliers.json';
import zakatFR from '@/locales/fr/zakat.json';
import shortcutsFR from '@/locales/fr/shortcuts.json';
import stockCountFR from '@/locales/fr/stock-count.json';
import cashFR from '@/locales/fr/cash.json';
import onlineFR from '@/locales/fr/online.json';
import displayFR from '@/locales/fr/display.json';
import invoiceScanFR from '@/locales/fr/invoice-scan.json';
import syncFR from '@/locales/fr/sync.json';
import offlineFR from '@/locales/fr/offline.json';
import supportFR from '@/locales/fr/support.json';

// --- ar ---
import authAR from '@/locales/ar/auth.json';
import commonAR from '@/locales/ar/common.json';
import customersAR from '@/locales/ar/customers.json';
import debtsAR from '@/locales/ar/debts.json';
import expensesAR from '@/locales/ar/expenses.json';
import flexyAR from '@/locales/ar/flexy.json';
import homeAR from '@/locales/ar/home.json';
import incomeAR from '@/locales/ar/income.json';
import inventoryAR from '@/locales/ar/inventory.json';
import ordersAR from '@/locales/ar/orders.json';
import packsAR from '@/locales/ar/packs.json';
import storeAR from '@/locales/ar/store.json';
import strategyAR from '@/locales/ar/strategy.json';
import storesNSAR from '@/locales/ar/stores.json';
import dashboardNSAR from '@/locales/ar/dashboard.json';
import ridersNSAR from '@/locales/ar/riders.json';
import moneyNSAR from '@/locales/ar/money.json';
import accountNSAR from '@/locales/ar/account.json';
import pricingNSAR from '@/locales/ar/pricing.json';
import printNSAR from '@/locales/ar/print.json';
import posAR from '@/locales/ar/pos.json';
import purchasesAR from '@/locales/ar/purchases.json';
import repairPrintAR from '@/locales/ar/repair-print.json';
import repairPurchasesAR from '@/locales/ar/repair-purchases.json';
import repairsAR from '@/locales/ar/repairs.json';
import searchNSAR from '@/locales/ar/search.json';
import reportsAR from '@/locales/ar/reports.json';
import settingsAR from '@/locales/ar/settings.json';
import sidebarAR from '@/locales/ar/sidebar.json';
import backupAR from '@/locales/ar/backup.json';
import statsAR from '@/locales/ar/stats.json';
import suppliersAR from '@/locales/ar/suppliers.json';
import zakatAR from '@/locales/ar/zakat.json';
import shortcutsAR from '@/locales/ar/shortcuts.json';
import stockCountAR from '@/locales/ar/stock-count.json';
import cashAR from '@/locales/ar/cash.json';
import onlineAR from '@/locales/ar/online.json';
import displayAR from '@/locales/ar/display.json';
import invoiceScanAR from '@/locales/ar/invoice-scan.json';
import syncAR from '@/locales/ar/sync.json';
import offlineAR from '@/locales/ar/offline.json';
import supportAR from '@/locales/ar/support.json';

const resources = {
  en: {
    translation: {
      ...authEN,
      ...commonEN,
      ...customersEN,
      ...debtsEN,
      ...expensesEN,
      ...flexyEN,
      ...homeEN,
      ...incomeEN,
      ...inventoryEN,
      ...ordersEN,
      ...packsEN,
      ...storeEN,
      ...strategyEN,
      ...storesNSEN,
      ...dashboardNSEN,
      ...ridersNSEN,
      ...moneyNSEN,
      ...accountNSEN,
      ...pricingNSEN,
      ...posEN,
      ...printNSEN,
      ...purchasesEN,
      ...repairPrintEN,
      ...repairPurchasesEN,
      ...repairsEN,
      ...reportsEN,
      ...searchNSEN,
      ...settingsEN,
      ...sidebarEN,
      ...backupEN,
      ...statsEN,
      ...suppliersEN,
      ...zakatEN,
      ...shortcutsEN,
      ...stockCountEN,
      ...cashEN,
      ...onlineEN,
      ...displayEN,
      ...invoiceScanEN,
      ...syncEN,
      ...offlineEN,
      ...supportEN,
      ...AREA_RESOURCES.en,
    },
  },
  fr: {
    translation: {
      ...authFR,
      ...commonFR,
      ...customersFR,
      ...debtsFR,
      ...expensesFR,
      ...flexyFR,
      ...homeFR,
      ...incomeFR,
      ...inventoryFR,
      ...ordersFR,
      ...packsFR,
      ...storeFR,
      ...strategyFR,
      ...storesNSFR,
      ...dashboardNSFR,
      ...ridersNSFR,
      ...moneyNSFR,
      ...accountNSFR,
      ...pricingNSFR,
      ...posFR,
      ...printNSFR,
      ...purchasesFR,
      ...repairPrintFR,
      ...repairPurchasesFR,
      ...repairsFR,
      ...reportsFR,
      ...searchNSFR,
      ...settingsFR,
      ...sidebarFR,
      ...backupFR,
      ...statsFR,
      ...suppliersFR,
      ...zakatFR,
      ...shortcutsFR,
      ...stockCountFR,
      ...cashFR,
      ...onlineFR,
      ...displayFR,
      ...invoiceScanFR,
      ...syncFR,
      ...offlineFR,
      ...supportFR,
      ...AREA_RESOURCES.fr,
    },
  },
  ar: {
    translation: {
      ...authAR,
      ...commonAR,
      ...customersAR,
      ...debtsAR,
      ...expensesAR,
      ...flexyAR,
      ...homeAR,
      ...incomeAR,
      ...inventoryAR,
      ...ordersAR,
      ...packsAR,
      ...storeAR,
      ...strategyAR,
      ...storesNSAR,
      ...dashboardNSAR,
      ...ridersNSAR,
      ...moneyNSAR,
      ...accountNSAR,
      ...pricingNSAR,
      ...posAR,
      ...printNSAR,
      ...purchasesAR,
      ...repairPrintAR,
      ...repairPurchasesAR,
      ...repairsAR,
      ...reportsAR,
      ...searchNSAR,
      ...settingsAR,
      ...sidebarAR,
      ...backupAR,
      ...statsAR,
      ...suppliersAR,
      ...zakatAR,
      ...shortcutsAR,
      ...stockCountAR,
      ...cashAR,
      ...onlineAR,
      ...displayAR,
      ...invoiceScanAR,
      ...syncAR,
      ...offlineAR,
      ...supportAR,
      ...AREA_RESOURCES.ar,
    },
  },
};

const getInitialLanguage = (): AppLanguage => {
  if (typeof window !== 'undefined') {
    const storedLang = localStorage.getItem('language');
    if (isSupportedLanguage(storedLang)) return storedLang;
  }
  return 'en';
};

i18n.use(initReactI18next).init({
  resources,
  lng: getInitialLanguage(), // default language
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false, // react already safes from xss
    // In Arabic, wrap interpolated values (phones, "#A1B2C3" codes, amounts,
    // "2×") in Unicode first-strong isolates so the bidi algorithm does not
    // reorder them against the surrounding RTL sentence.
    alwaysFormat: true,
    format: (value: unknown, _format: string | undefined, lng: string | undefined) =>
      lng === 'ar' && (typeof value === 'string' || typeof value === 'number')
        ? `\u2068${value}\u2069`
        : (value as string),
  },
  react: {
    useSuspense: false, // this is important for server-side rendering
  },
});

/**
 * Removes the bidi isolates the Arabic formatter adds, for text that leaves the
 * screen (WhatsApp / SMS messages, clipboard): older phones may show them as boxes.
 */
export const plainText = (s: string) => s.replace(/[\u2066-\u2069]/g, "");

export default i18n;
