"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Route-level error boundary for everything under `app/`.
 *
 * Without this a single render throw anywhere in the tree unmounts the whole
 * application and leaves a blank white page, with the cause visible only in
 * the console.
 *
 * Deliberately does NOT use `useTranslation`: if the thing that threw was
 * inside a context provider, calling into that provider from the fallback
 * throws again and React escalates to `global-error.tsx`. The handful of
 * strings needed here are inlined instead, keyed off the `lang` attribute the
 * server already put on `<html>`.
 */
const COPY = {
  en: {
    badge: "Something went wrong",
    title: "This page ran into a problem",
    description:
      "The error has been logged. You can try again — if it keeps happening, go back to the dashboard and let an administrator know.",
    retry: "Try again",
    home: "Go to dashboard",
    details: "Technical details",
  },
  ar: {
    badge: "حدث خطأ ما",
    title: "واجهت هذه الصفحة مشكلة",
    description:
      "تم تسجيل الخطأ. يمكنك المحاولة مرة أخرى — وإذا استمرت المشكلة، عُد إلى لوحة التحكم وأبلغ المسؤول.",
    retry: "أعد المحاولة",
    home: "الذهاب إلى لوحة التحكم",
    details: "تفاصيل تقنية",
  },
} as const;

/**
 * The language already on `<html>`, read without a state-in-effect round trip.
 * `useSyncExternalStore` gives React an explicit server snapshot ("en") and a
 * client snapshot, which is exactly the shape of "this value only exists in
 * the browser" — no hydration warning, no cascading re-render.
 */
const neverChanges = () => () => {};

function useHtmlLang(): keyof typeof COPY {
  return useSyncExternalStore(
    neverChanges,
    () => (document.documentElement.lang === "ar" ? "ar" : "en"),
    () => "en" as const
  );
}

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const lang = useHtmlLang();

  useEffect(() => {
    console.error("[app/error]", error);
  }, [error]);

  const t = COPY[lang];

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-4">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden />
          </div>
          <CardTitle>{t.title}</CardTitle>
          <CardDescription>{t.description}</CardDescription>
        </CardHeader>

        <CardContent>
          <details className="rounded-md border bg-muted/40 p-3 text-sm">
            <summary className="cursor-pointer select-none font-medium text-muted-foreground">
              {t.details}
            </summary>
            <p className="mt-2 break-words font-mono text-xs text-muted-foreground">
              {error.message || t.badge}
            </p>
            {error.digest ? (
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                digest: {error.digest}
              </p>
            ) : null}
          </details>
        </CardContent>

        <CardFooter className="flex flex-col gap-2 sm:flex-row">
          <Button onClick={() => reset()} className="w-full sm:w-auto">
            <RotateCcw className="me-2 h-4 w-4" aria-hidden />
            {t.retry}
          </Button>
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <Link href="/">
              <Home className="me-2 h-4 w-4" aria-hidden />
              {t.home}
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
