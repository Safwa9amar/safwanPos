import "./globals.css";

import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import React from "react";

import { Cairo, Inter, Poppins } from "next/font/google";

import { Providers } from "@/components/root-layout-client";
import { authMarker } from "@/lib/blink/auth-state";
import { loadAuthUser } from "@/lib/blink/auth-user";
import { MOTION_BOOT_SCRIPT } from "@/lib/motion";
import { isSupportedLanguage, type AppLanguage } from "@/lib/languages";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});
const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Blink POS",
    template: "%s · Blink POS",
  },
  description:
    "Blink POS — the in-shop till for Blink merchants: sales, inventory, customers, suppliers, repairs and online orders.",
  applicationName: "Blink POS",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#EE335F",
  // Android Chrome: the page shrinks above the on-screen keyboard instead of sliding under it (iOS ignores this; the
  // keyboard-overlap helper in components/numpad covers it with the visual viewport).
  interactiveWidget: "resizes-content",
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

async function getLanguage(): Promise<AppLanguage> {
  // `cookies()` returns a Promise in Next 15.
  const value = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  return isSupportedLanguage(value) ? value : "en";
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getLanguage();
  const dir = lang === "ar" ? "rtl" : "ltr";
  const fontClass = lang === "ar" ? "font-cairo" : "font-inter";
  const auth = await loadAuthUser();

  return (
    // `suppressHydrationWarning`: ThemeProvider writes the theme class onto
    // <html> on mount, and AppWithDirection may correct lang/dir if the user
    // changed language in a tab that never wrote the cookie.
    <html lang={lang} dir={dir} data-auth={authMarker(auth)} suppressHydrationWarning>
      <head>
        {/* Applies the per-device Animations switch before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT_SCRIPT }} />
      </head>
      <body
        className={`h-full ${fontClass} ${poppins.variable} ${inter.variable} ${cairo.variable}`}
        suppressHydrationWarning
      >
        <Providers
          initialUser={auth.user}
          authReason={auth.user ? null : auth.reason}
          authStoreId={auth.user ? null : auth.storeId}
        >{children}</Providers>
      </body>
    </html>
  );
}
