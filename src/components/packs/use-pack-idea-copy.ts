"use client";

import { useCallback } from "react";

import { useTranslation } from "@/hooks/use-translation";
import type { PackIdea } from "@/lib/blink/types/packs";

export interface PackIdeaCopy {
  title: string;
  description: string;
  badge: string;
}

/**
 * Title / description / badge for a server pack idea. The server sends no
 * copy — only the idea's `kind` and params — so the text is written here, with
 * the same keys and wording as the Blink app (`pack-idea-copy.ts`).
 */
export function usePackIdeaCopy() {
  const { t } = useTranslation();
  return useCallback(
    (idea: PackIdea): PackIdeaCopy => {
      const count = idea.ordersCount;
      switch (idea.kind) {
        case "bought_together": {
          const [a, b] = idea.items;
          return {
            title:
              a && b
                ? t("packs.ideas.bought_together_title", { first: a.name, second: b.name })
                : t("packs.ideas.bought_together_badge"),
            description: t("packs.ideas.bought_together_desc", { count }),
            badge: t("packs.ideas.bought_together_badge"),
          };
        }
        case "top_sellers":
          return {
            title: t("packs.ideas.top_sellers_title"),
            description:
              count > 0
                ? t("packs.ideas.top_sellers_desc", { count })
                : t("packs.ideas.top_sellers_desc_plain"),
            badge: t("packs.ideas.top_sellers_badge"),
          };
        case "category_multibuy": {
          const category = idea.category ?? t("packs.ideas.category_fallback");
          return {
            title: t("packs.ideas.category_multibuy_title", { category }),
            description: t("packs.ideas.category_multibuy_desc", { category }),
            badge: t("packs.ideas.category_multibuy_badge"),
          };
        }
        case "starter":
        default:
          return {
            title:
              idea.sameKind > 1
                ? t("packs.ideas.starter_title_numbered", { n: idea.nth })
                : t("packs.ideas.starter_title"),
            description: t("packs.ideas.starter_desc"),
            badge: t("packs.ideas.starter_badge"),
          };
      }
    },
    [t]
  );
}
