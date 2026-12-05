"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";

import { resolveReviewItem, type ReviewItem } from "@/app/settings/sync/review/actions";
import { KeepMineButton } from "@/components/sync/keep-mine-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { groupIssues } from "@/lib/offline/catalog-issue-text";
import { formatIssueLine, issueText } from "@/lib/sync-issue-text";

export function ReviewList({ initialItems }: { initialItems: ReviewItem[] }) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [pending, startTransition] = useTransition();

  const check = (id: string) =>
    startTransition(async () => {
      const res = await resolveReviewItem(id);
      if (!res.success) {
        toast({ variant: "destructive", title: t("sync.review.failed") });
        return;
      }
      setItems((list) => list.filter((i) => i.id !== id));
      router.refresh();
    });

  const drop = (id: string) => {
    setItems((list) => list.filter((i) => i.id !== id));
    router.refresh();
  };

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) : "");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("sync.review.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sync.review.subtitle")}</p>
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">{t("sync.review.empty")}</p>}
      {groupIssues(items).map((g) => {
        const cards = g.items.map((item) => {
        const text = issueText(item);
        return (
          <Card key={item.id}>
            <CardContent className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-semibold">{t(text.key)}</span>
                {text.title && <span className="text-sm font-medium"><bdi>{text.title}</bdi></span>}
                {text.receiptNo && (
                  <span className="text-sm text-muted-foreground">
                    <bdi>#{text.receiptNo}</bdi>
                  </span>
                )}
              </div>
              <ul className="flex flex-col gap-1 text-sm">
                {text.lines.map((line, i) => (
                  <li key={i}>
                    <bdi>
                      {t(line.key, formatIssueLine(line, { money: formatCurrency, date: (iso) => new Date(iso).toLocaleDateString(i18n.language), t }))}
                    </bdi>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {[item.tillName, item.staffName ?? t("sync.review.owner"), when(item.occurredAt)].filter(Boolean).join(" · ")}
              </p>
              <div className="flex flex-wrap gap-2">
                {text.keepMine && <KeepMineButton keep={text.keepMine} issueId={item.id} onDone={(resolved) => (resolved ? drop(item.id) : check(item.id))} />}
                <Button size="sm" disabled={pending} onClick={() => check(item.id)}>
                  <Check className="h-4 w-4" aria-hidden />
                  {t(text.keepMine ? "sync.review.keepTheirs" : "sync.review.checked")}
                </Button>
                {text.saleId && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/reports/history?sale=${text.saleId}`}>
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      {t("sync.review.openSale")}
                    </Link>
                  </Button>
                )}
                {text.href && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={text.href}>
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      {t("sync.review.open")}
                    </Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        );
      });
        if (!g.group) return cards;
        return (
          <section key={g.group} className="flex flex-col gap-2 rounded-lg border border-dashed p-2">
            <h2 className="px-1 text-xs font-medium text-muted-foreground">{t("sync.review.groupTitle")}</h2>
            {cards}
          </section>
        );
      })}
    </div>
  );
}
