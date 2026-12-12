"use client";

import { trackFeature } from "@/lib/usage";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { PRICE_LEVELS, type PriceLevel } from "@/lib/price-levels";

const LABEL: Record<PriceLevel, "pos.level.retail" | "pos.level.semi" | "pos.level.wholesale"> = {
  1: "pos.level.retail",
  2: "pos.level.semi",
  3: "pos.level.wholesale",
};

/** Three small buttons: retail / semi-wholesale / wholesale. The caller shows it only when some product has a level price. */
export function PriceLevelSwitch({ level, onChange }: { level: PriceLevel; onChange: (level: PriceLevel) => void }) {
  const { t } = useTranslation("translation");
  return (
    <div role="radiogroup" aria-label={t("pos.level.title")} className="inline-flex overflow-hidden rounded-lg border bg-muted/40 text-xs font-semibold">
      {PRICE_LEVELS.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={level === l}
          onClick={() => { if (level !== l) { trackFeature("price_level.switch"); onChange(l); } }}
          className={cn(
            "whitespace-nowrap px-2.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            level === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          )}
        >
          {t(LABEL[l])}
        </button>
      ))}
    </div>
  );
}
