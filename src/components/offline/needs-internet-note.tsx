"use client";

import { WifiOff } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";

/** A short, calm explanation next to a button that cannot work without the internet. `messageKey` is a `sync.needsInternet.*` key. */
export function NeedsInternetNote({ messageKey }: { messageKey: string }) {
  const { t } = useTranslation();
  return (
    <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground" role="status">
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t(messageKey)}</span>
    </p>
  );
}
