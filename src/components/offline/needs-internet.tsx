"use client";

import type { ReactNode } from "react";
import { Loader2, WifiOff } from "lucide-react";

import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import { connectivityGate } from "@/lib/offline/online-only-controls";

/**
 * The whole page (or a whole section) of something that can never work offline: sign-in, Blink Cash payments, Flexy top-up,
 * AI features, backup, account deletion. The page still opens (its shell is cached) and explains in plain words.
 * Online: renders `children`. Offline: the explanation instead. Before the first check answered ("unknown", the first moments
 * after load): a neutral "Checking the connection…" (no offline wording), then one of the two.
 * `OnlineOnly` (components/offline/online-only.tsx) is the small version for one control inside an otherwise offline page.
 */
export function NeedsInternet({ children, title, body }: { children?: ReactNode; /** Translated title (default: "This needs the internet"). */ title?: string; /** Translated sentence saying what is unavailable (default: a generic one). */ body?: string }) {
  const { t } = useTranslation();
  const gate = connectivityGate(useSync().state.connectivity);
  if (gate === "ready") return <>{children}</>;
  if (gate === "pending") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-10 text-center" role="status" aria-busy="true">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">{t("offline.checking")}</p>
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-10 text-center" role="status">
      <WifiOff className="h-10 w-10 text-muted-foreground" aria-hidden />
      <h2 className="font-poppins text-lg font-semibold">{title ?? t("offline.needsInternet.title")}</h2>
      <p className="text-sm text-muted-foreground">{body ?? t("offline.needsInternet.body")}</p>
    </div>
  );
}
