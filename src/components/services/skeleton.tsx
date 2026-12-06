"use client";

import { Loader2 } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";

/** The loading state of a services page while its first answer (or its saved copy) is on the way. */
export function ServicesLoading() {
  const { t } = useTranslation();
  return (
    <div className="flex justify-center p-10" role="status" aria-label={t("flexy.wallet.loading")}>
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
    </div>
  );
}
