"use client";

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { I18nextProvider, useTranslation as useI18nextTranslation } from 'react-i18next';
import i18n, { isSupportedLanguage, type AppLanguage } from '@/lib/i18n';

// --- Language Context ---
type Language = AppLanguage;
type Direction = 'ltr' | 'rtl';

interface LanguageContextType {
  language: Language;
  setLanguage: (language: Language) => void;
  dir: Direction;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

/**
 * Mirrored into a cookie as well as localStorage.
 *
 * `src/app/layout.tsx` reads this cookie on the server so the initial HTML
 * carries the right `lang`/`dir`. localStorage is invisible to the server, so
 * on its own it can only ever fix the direction after hydration — which is the
 * flash of left-to-right Arabic this cookie exists to remove.
 */
const LANGUAGE_STORAGE_KEY = 'language';
const LANGUAGE_COOKIE = 'language';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function writeLanguageCookie(lang: Language) {
  if (typeof document === 'undefined') return;
  // Not httpOnly on purpose: it is a display preference, not a credential, and
  // the client is the one that knows about the change.
  document.cookie = `${LANGUAGE_COOKIE}=${lang}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
}

function readLanguageCookie(): Language | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(
    new RegExp(`(?:^|; )${LANGUAGE_COOKIE}=([^;]*)`)
  );
  const value = match?.[1];
  return isSupportedLanguage(value) ? value : null;
}

// --- Language Provider Component ---
export const LanguageProvider = ({ children }: { children: ReactNode }) => {
  useI18nextTranslation();
  const [language, setLanguageState] = useState<Language>(i18n.language as Language || 'en');

  useEffect(() => {
    const storedLanguage = localStorage.getItem(LANGUAGE_STORAGE_KEY) as Language | null;
    const effective: Language =
      isSupportedLanguage(storedLanguage)
        ? storedLanguage
        : (i18n.language as Language) || 'en';

    if (i18n.language !== effective) {
      i18n.changeLanguage(effective);
    }

    // Backfill the cookie for users who picked a language before it existed,
    // so their *next* page load is server-rendered in the right direction.
    if (readLanguageCookie() !== effective) {
      writeLanguageCookie(effective);
    }
  }, []);

  const handleSetLanguage = (lang: Language) => {
    i18n.changeLanguage(lang);
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    writeLanguageCookie(lang);
  };

  useEffect(() => {
    const handleLanguageChanged = (lng: string) => {
        setLanguageState(lng as Language);
    };
    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
        i18n.off('languageChanged', handleLanguageChanged);
    };
  }, []);

  const dir: Direction = (language === 'ar') ? 'rtl' : 'ltr';

  const contextValue = { language, setLanguage: handleSetLanguage, dir };

  return (
    <LanguageContext.Provider value={contextValue}>
        <I18nextProvider i18n={i18n}>
            {children}
        </I18nextProvider>
    </LanguageContext.Provider>
  );
};
