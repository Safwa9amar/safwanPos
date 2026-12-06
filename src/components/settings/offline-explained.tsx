"use client";

import type { ReactNode } from "react";

import { NeedsInternet } from "@/components/offline/needs-internet";
import { useTranslation } from "@/hooks/use-translation";

/**
 * `NeedsInternet` with this area's own words (the server pages cannot translate). Online it renders the children;
 * offline it says in plain words what is unavailable. `titleKey` / `bodyKey` are `area-settings.json` keys.
 */
export function OfflineExplained({ titleKey, bodyKey, children }: { titleKey: string; bodyKey: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <NeedsInternet title={t(titleKey as never)} body={t(bodyKey as never)}>
      {children}
    </NeedsInternet>
  );
}
