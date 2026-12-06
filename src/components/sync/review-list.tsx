"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Check, ExternalLink, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { resolveReviewItem, type ReviewItem } from "@/app/settings/sync/review/actions";
import { KeepMineButton } from "@/components/sync/keep-mine-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { groupIssues } from "@/lib/offline/catalog-issue-text";
import { canUseOnlineOnly, connectivityGate } from "@/lib/offline/online-only-controls";
import { formatIssueLine, issueText } from "@/lib/sync-issue-text";

/**
 * The open review items. `items` is the saved list (it shows offline). Resolving an item (checked / keep mine / keep theirs)
 * acts on what Blink has saved, so it needs the internet: offline the buttons are hidden and one note says why.
 * `onChanged` refreshes the list after an item was resolved.
 */
export function ReviewList({ items: all, onChanged, header }: { items: ReviewItem[]; onChanged: () => void; header?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const connectivity = useSync().state.connectivity;
  const online = canUseOnlineOnly(connectivity);
  const offline = connectivityGate(connectivity) === "offline";
  // Items resolved here disappear at once; the refetch then confirms it.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const items = all.filter((i) => !gone.has(i.id));
  const hide = (id: string) => setGone((s) => new Set(s).add(id));
  const [pending, startTransition] = useTransition();

  const check = (id: string) =>
    startTransition(async () => {
      const res = await resolveReviewItem(id);
      if (!res.success) {
        toast({ variant: "destructive", title: t("sync.review.failed") });
        return;
      }
      hide(id);
      onChanged();
    });

  const drop = (id: string) => {
    hide(id);
    onChanged();
  };

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) : "");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 sm:p-6">
      {header}
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("sync.review.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sync.review.subtitle")}</p>
      </div>
      {offline && items.length > 0 && (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">
          <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{t("settings.review.offlineNote")}</span>
        </p>
      )}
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
                {online && text.keepMine && <KeepMineButton keep={text.keepMine} issueId={item.id} onDone={(resolved) => (resolved ? drop(item.id) : check(item.id))} />}
                {online && (
                  <Button size="sm" disabled={pending} onClick={() => check(item.id)}>
                    <Check className="h-4 w-4" aria-hidden />
                    {t(text.keepMine ? "sync.review.keepTheirs" : "sync.review.checked")}
                  </Button>
                )}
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
