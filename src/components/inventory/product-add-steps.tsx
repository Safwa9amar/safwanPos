"use client";

import { Check } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

const STEPS = ["product", "price", "stock"] as const;

/** Product / Price / Stock progress under the add sheet's header; each step turns green when filled. */
export function ProductAddSteps({ done }: { done: readonly [boolean, boolean, boolean] }) {
  const { t } = useTranslation();
  return (
    <ol className="flex shrink-0 gap-1.5 border-b bg-card px-4 py-2.5" aria-label={t("inventory.add.steps")}>
      {STEPS.map((id, i) => (
        <li
          key={id}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap text-xs font-bold transition-colors sm:justify-start",
            done[i] ? "text-success" : "text-muted-foreground"
          )}
        >
          <span
            className={cn(
              "grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] tabular-nums transition-colors",
              done[i] ? "bg-success text-white" : "bg-muted"
            )}
          >
            {done[i] ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
          </span>
          <span className="hidden sm:inline">{t(`inventory.add.step.${id}` as any)}</span>
          <span className="sr-only sm:hidden">{t(`inventory.add.step.${id}` as any)}</span>
          {done[i] && <span className="sr-only">{t("inventory.add.stepDone")}</span>}
        </li>
      ))}
    </ol>
  );
}
