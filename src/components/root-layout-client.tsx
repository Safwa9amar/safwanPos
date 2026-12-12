"use client";

import React, { Suspense, useEffect } from "react";
import { DirectionProvider } from "@radix-ui/react-direction";

import { AuthProvider } from "@/context/auth-context";
import { CurrencyProvider } from "@/context/currency-context";
import { LanguageProvider, useLanguage } from "@/context/language-context";
import { NavigationProvider } from "@/context/navigation-context";
import { SoundProvider } from "@/context/sound-context";
import { SyncProvider } from "@/context/sync-context";
import { ThemeProvider } from "@/context/theme-context";
import { ProductExpirationNotifier } from "@/components/product-expiration-notifier";
import { NavigationProgress } from "@/components/shell/navigation-progress";
import { MotionInit } from "@/components/shell/motion-init";
import { UsageTracker } from "@/components/shell/usage-tracker";
import { Toaster } from "@/components/ui/toaster";
import type { AuthReason } from "@/lib/blink/auth-state";
import type { AuthUser } from "@/lib/blink/types/core";

/**
 * Keeps `<html lang/dir>` and the body font in sync AFTER hydration.
 *
 * The initial values are rendered by the server from the `language` cookie
 * (see `src/app/layout.tsx`), so Arabic no longer paints left-to-right and
 * then flips. This effect only handles the case where the user switches
 * language at runtime.
 */
export const AppWithDirection = ({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) => {
  const { language, dir } = useLanguage();

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
    const bodyClass = language === "ar" ? "font-cairo" : "font-inter";
    // Keep the next/font variable classes the server rendered on <body>.
    const fontVars = Array.from(document.body.classList).filter((c) =>
      /^__variable_/.test(c)
    );
    document.body.className = ["h-full", bodyClass, ...fontVars].join(" ");
  }, [language, dir]);

  // Radix primitives (Tabs, ScrollArea, menus, RadioGroup, Slider…) stamp
  // dir="ltr" on their root unless a DirectionProvider says otherwise — that
  // forced whole tab panels (e.g. /strategy) left-to-right in Arabic.
  return <DirectionProvider dir={dir}>{children}</DirectionProvider>;
};

/**
 * Works around Radix leaving `pointer-events: none` on `<body>`.
 *
 * DECISION: KEPT DELIBERATELY. `@radix-ui/react-dismissable-layer` (1.1.11,
 * pulled in by the Dialog/Sheet/Select primitives in use here) still sets
 * `document.body.style.pointerEvents = "none"` while a modal layer is open and
 * restores it from a single module-level variable on unmount. That is the same
 * mechanism that produces the well-known "body stuck at pointer-events: none
 * after a dialog closes" reports, and it has not changed in this version, so
 * the bug this hack was written for cannot be shown to be gone. Removing it
 * risks a dead sidebar in production for no benefit.
 *
 * The cost of keeping it: it also defeats Radix's *intended* behaviour of
 * blocking clicks outside an open modal. If that matters, the right fix is to
 * scope the reset to "no Radix layer is currently mounted" rather than to
 * remove this outright.
 */
function useRadixPointerEventsWorkaround() {
  useEffect(() => {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (
          mutation.type === "attributes" &&
          mutation.attributeName === "style"
        ) {
          const body = document.body;
          if (body.style.pointerEvents === "none") {
            body.style.pointerEvents = "auto";
          }
        }
      });
    });

    observer.observe(document.body, { attributes: true });

    return () => observer.disconnect();
  }, []);
}

/**
 * Every client-side context the app needs, in one component, so that
 * `src/app/layout.tsx` can stay a server component and emit `lang`/`dir` in
 * the initial HTML.
 */
export function Providers({
  children,
  initialUser = null,
  authReason = null,
  authStoreId = null,
}: Readonly<{
  children: React.ReactNode;
  initialUser?: AuthUser | null;
  authReason?: AuthReason | null;
  authStoreId?: string | null;
}>) {
  useRadixPointerEventsWorkaround();

  return (
    <LanguageProvider>
      <ThemeProvider>
        <AppWithDirection>
          <Suspense fallback={null}>
            <NavigationProgress />
            <MotionInit />
            <UsageTracker />
          </Suspense>
          <NavigationProvider>
            <CurrencyProvider>
              <AuthProvider initialUser={initialUser} reason={authReason} storeId={authStoreId}>
                <SoundProvider>
                  <SyncProvider>
                    <ProductExpirationNotifier />
                    {children}
                    <Toaster />
                  </SyncProvider>
                </SoundProvider>
              </AuthProvider>
            </CurrencyProvider>
          </NavigationProvider>
        </AppWithDirection>
      </ThemeProvider>
    </LanguageProvider>
  );
}
