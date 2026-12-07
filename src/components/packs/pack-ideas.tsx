"use client";

import { Lightbulb } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { PackIdea } from "@/lib/blink/types/packs";

import { PackImage } from "./pack-image";
import { usePackIdeaCopy } from "./use-pack-idea-copy";

interface Props {
  ideas: PackIdea[];
  failed: boolean;
  onUse: (idea: PackIdea, title: string) => void;
}

/** Suggested bundles from `/pack-suggestions`; one click prefills the create form. */
export function PackIdeas({ ideas, failed, onUse }: Props) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const copy = usePackIdeaCopy();

  if (failed && ideas.length === 0) {
    return <p className="empty-text py-10 text-center text-sm text-muted-foreground">{t("packs.ideas.load_error")}</p>;
  }
  if (ideas.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <Lightbulb className="h-8 w-8 text-muted-foreground" aria-hidden />
        <p className="font-medium">{t("packs.ideas.empty_title")}</p>
        <p className="max-w-sm text-sm text-muted-foreground">{t("packs.ideas.empty_desc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("packs.suggest_banner")}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {ideas.map((idea) => {
          const c = copy(idea);
          return (
            <Card key={idea.id} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{c.title}</h3>
                  <p className="text-xs text-muted-foreground">{c.description}</p>
                </div>
                <Badge variant="secondary" className="shrink-0">
                  {c.badge}
                </Badge>
              </div>
              <ul className="space-y-1.5">
                {idea.items.map((it) => (
                  <li key={it.productId} className="flex items-center gap-2 text-sm">
                    <PackImage src={it.image} alt={it.name} className="h-8 w-8" />
                    <span className="min-w-0 flex-1 truncate">
                      {t("packs.ideas.item_qty", { name: it.name, qty: it.quantity })}
                    </span>
                    {it.qtyPromoEnabled && (
                      <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                        {t("packs.buy_get_short", { buy: it.buyQty, get: it.getQty })}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {idea.discountEnabled && (
                  <Badge variant="outline" className="px-1.5 py-0">
                    {t("packs.percent_off", { percent: idea.discountPercent })}
                  </Badge>
                )}
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-bold text-primary">{formatCurrency(idea.price)}</span>
                  {idea.price < idea.originalPrice && (
                    <span className="text-xs text-muted-foreground line-through">
                      {formatCurrency(idea.originalPrice)}
                    </span>
                  )}
                </div>
                <Button size="sm" onClick={() => onUse(idea, c.title)}>
                  {t("packs.customize")}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
