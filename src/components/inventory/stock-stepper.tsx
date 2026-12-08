"use client";

import { Minus, Plus } from "lucide-react";
import type { UseFormRegisterReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";

interface Props {
  id: string;
  reg: UseFormRegisterReturn;
  step: string;
  onStep: (direction: 1 | -1) => void;
}

/** Opening stock with - / + buttons around the number field (a numeric input, so the on-screen number pad still attaches). */
export function StockStepper({ id, reg, step, onStep }: Props) {
  const { t } = useTranslation();
  const btn =
    "grid h-11 w-11 shrink-0 place-items-center bg-muted text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <div className="flex items-center overflow-hidden rounded-xl border-[1.5px] bg-background focus-within:border-primary" dir="ltr">
      <button type="button" className={btn} onClick={() => onStep(-1)} aria-label={t("inventory.add.decrease")}>
        <Minus className="h-4 w-4" aria-hidden />
      </button>
      <Input
        id={id}
        type="number"
        step={step}
        min="0"
        className="h-11 min-w-0 flex-1 rounded-none border-0 bg-transparent px-1 text-center text-lg font-extrabold tabular-nums shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
        {...reg}
      />
      <button type="button" className={btn} onClick={() => onStep(1)} aria-label={t("inventory.add.increase")}>
        <Plus className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
