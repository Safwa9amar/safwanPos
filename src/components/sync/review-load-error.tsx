"use client";

import { useTransition } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** The review list could not be loaded (offline, or Blink did not answer): say so, never "Nothing to review". */
export function ReviewLoadError() {
  const { t } = useTranslation();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 p-8 text-center" role="alert">
      <TriangleAlert className="h-10 w-10 text-destructive" aria-hidden />
      <h2 className="text-lg font-semibold">{t("sync.review.load_failed_title")}</h2>
      <p className="text-sm text-muted-foreground">{t("sync.review.load_failed_body")}</p>
      <Button onClick={() => startTransition(() => router.refresh())} disabled={pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {t("sync.review.retry")}
      </Button>
    </div>
  );
}
