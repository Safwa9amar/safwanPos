"use client";

import { useEffect, useSyncExternalStore } from "react";

import "./globals.css";

/**
 * Last-resort boundary: catches errors thrown by the root layout itself, or by
 * a provider that `app/error.tsx` would have needed in order to render.
 *
 * It REPLACES the root layout, so it must supply its own `<html>` and `<body>`
 * and it cannot use any app context — no providers, no i18n, no theme. The
 * styling below is therefore intentionally self-contained Tailwind on explicit
 * colours rather than the design-system tokens, which may be exactly what
 * failed to load.
 */
const COPY = {
  en: {
    title: "The application could not start",
    description:
      "An unexpected error stopped SafwanPOS from loading. Reloading usually fixes it. If it does not, contact your administrator.",
    retry: "Reload the app",
    details: "Technical details",
  },
  ar: {
    title: "تعذّر تشغيل التطبيق",
    description:
      "أدى خطأ غير متوقع إلى منع تحميل SafwanPOS. عادةً ما تحل إعادة التحميل المشكلة. وإذا لم تُحل، تواصل مع المسؤول.",
    retry: "إعادة تحميل التطبيق",
    details: "تفاصيل تقنية",
  },
} as const;

/** See the note on the same helper in `app/error.tsx`. */
const neverChanges = () => () => {};

function useHtmlLang(): keyof typeof COPY {
  return useSyncExternalStore(
    neverChanges,
    () => (document.documentElement.lang === "ar" ? "ar" : "en"),
    () => "en" as const
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const lang = useHtmlLang();

  useEffect(() => {
    console.error("[app/global-error]", error);
  }, [error]);

  const t = COPY[lang];
  const dir = lang === "ar" ? "rtl" : "ltr";

  return (
    <html lang={lang} dir={dir}>
      <body className="h-full">
        <div className="flex min-h-screen w-full items-center justify-center bg-neutral-50 p-4 text-neutral-900">
          <div className="w-full max-w-lg rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              {/* Inline SVG: an icon library import is one more thing that can
                  be the reason we are on this screen. */}
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-6 w-6 text-red-600"
                aria-hidden
              >
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
              </svg>
            </div>

            <h1 className="text-xl font-semibold tracking-tight">{t.title}</h1>
            <p className="mt-2 text-sm text-neutral-600">{t.description}</p>

            <details className="mt-4 rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm">
              <summary className="cursor-pointer select-none font-medium text-neutral-600">
                {t.details}
              </summary>
              <p className="mt-2 break-words font-mono text-xs text-neutral-600">
                {error.message}
              </p>
              {error.digest ? (
                <p className="mt-1 font-mono text-xs text-neutral-600">
                  digest: {error.digest}
                </p>
              ) : null}
            </details>

            <button
              type="button"
              onClick={() => reset()}
              className="mt-6 inline-flex h-10 w-full items-center justify-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 sm:w-auto"
            >
              {t.retry}
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
