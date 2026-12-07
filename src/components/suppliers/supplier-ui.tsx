"use client";

import { FadeImage as Image } from "@/components/ui/fade-image";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

const TONES = [
  "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
  "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
];

/** The same colour for the same supplier on every screen. */
export const toneOf = (key: string) => TONES[[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];

/** The supplier's logo, or its initial on a soft colour. */
export function SupplierAvatar({ id, name, logoUrl, className }: { id: string; name: string; logoUrl?: string | null; className?: string }) {
  if (logoUrl) {
    return (
      <div className={cn("relative h-11 w-11 shrink-0 overflow-hidden rounded-2xl bg-muted", className)}>
        <Image src={logoUrl} alt={name} fill className="object-contain" />
      </div>
    );
  }
  return (
    <div aria-hidden className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-base font-extrabold", toneOf(id), className)}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

/** Dates in the screen's language, with Latin digits in Arabic. */
export function useDates() {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const tag = i18n.language?.startsWith("ar") ? "ar-DZ" : i18n.language || "en";
    const short = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" });
    const long = new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", year: "numeric" });
    const time = new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit" });
    return { short: (d: Date) => short.format(d), long: (d: Date) => long.format(d), time: (d: Date) => time.format(d) };
  }, [i18n.language]);
}
