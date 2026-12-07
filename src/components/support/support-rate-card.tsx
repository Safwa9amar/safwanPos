"use client";

import { Loader2, Star } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

const COMMENT_MAX = 500;

/** "How did we do?" under a resolved chat: 1 to 5 stars and an optional comment (CSAT), like the Blink app. */
export function SupportRateCard({ onSubmit, onExpand }: { onSubmit: (rating: number, comment: string) => Promise<boolean>; onExpand?: () => void }) {
  const { t } = useTranslation();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const pick = (n: number) => {
    const first = rating === 0;
    setRating(n);
    setFailed(false);
    if (first) onExpand?.();
  };

  const submit = async () => {
    if (!rating || sending) return;
    setSending(true);
    setFailed(false);
    const ok = await onSubmit(rating, comment);
    setSending(false);
    if (!ok) setFailed(true);
  };

  return (
    <div className="animate-fade-up rounded-2xl border bg-card p-4 text-center">
      <p className="font-semibold">{t("support.rate.title")}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">{t("support.rate.subtitle")}</p>
      <div className="mt-3 flex justify-center gap-1" role="radiogroup" aria-label={t("support.rate.title")} dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={t("support.rate.star", { count: n })}
            disabled={sending}
            onClick={() => pick(n)}
            className="rounded-md p-1 text-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <Star className={cn("h-8 w-8 transition-transform active:scale-90", n <= rating ? "fill-current" : "text-border")} />
          </button>
        ))}
      </div>
      {rating > 0 && (
        <div className="mt-3 space-y-2 text-start">
          <Textarea
            dir="auto"
            value={comment}
            maxLength={COMMENT_MAX}
            rows={3}
            disabled={sending}
            placeholder={t("support.rate.comment_placeholder")}
            aria-label={t("support.rate.comment_placeholder")}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            className="min-h-[72px] resize-none"
          />
          {failed && (
            <p className="text-sm text-destructive" role="alert">
              {t("support.rate.failed")}
            </p>
          )}
          <Button className="w-full" onClick={submit} disabled={sending}>
            {sending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("support.rate.send")}
          </Button>
        </div>
      )}
    </div>
  );
}
