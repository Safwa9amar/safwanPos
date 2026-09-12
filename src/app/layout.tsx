import "./globals.css";

import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import React from "react";

import { Providers } from "@/components/root-layout-client";

export const metadata: Metadata = {
  title: {
    default: "SafwanPOS",
    template: "%s · SafwanPOS",
  },
  description:
    "A minimalist, fully functional Point-of-Sale (POS) system for small retail shops — sales, inventory, customers, suppliers and reporting.",
  applicationName: "SafwanPOS",
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

/**
 * The language cookie written by `LanguageProvider`.
 *
 * Reading it here is what lets the server emit the correct `lang` and `dir` in
 * the very first byte of HTML. Before this, the layout hardcoded
 * `<html lang="en">` and a `useEffect` flipped the direction after hydration,
 * so an Arabic user watched the whole UI mirror itself on every page load.
 */
const LANGUAGE_COOKIE = "language";

type Language = "en" | "ar";

async function getLanguage(): Promise<Language> {
  // `cookies()` returns a Promise in Next 15.
  const value = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  return value === "ar" ? "ar" : "en";
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getLanguage();
  const dir = lang === "ar" ? "rtl" : "ltr";
  const fontClass = lang === "ar" ? "font-cairo" : "font-inter";

  return (
    // `suppressHydrationWarning`: ThemeProvider writes the theme class onto
    // <html> on mount, and AppWithDirection may correct lang/dir if the user
    // changed language in a tab that never wrote the cookie.
    <html lang={lang} dir={dir} suppressHydrationWarning>
      <body className={`h-full ${fontClass}`} suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
