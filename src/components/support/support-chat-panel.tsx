"use client";

import { Headset, Loader2, UserRound, WifiOff } from "lucide-react";
import { useCallback, useState } from "react";

import { SupportComposer } from "@/components/support/support-composer";
import { SupportMessageList } from "@/components/support/support-message-list";
import { SupportRateCard } from "@/components/support/support-rate-card";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { SupportChat } from "@/hooks/use-support-chat";
import { isEmptyThread } from "@/lib/support-chat";

const SUGGESTIONS = ["sync", "add_product", "printer", "blink_cash"] as const;

/**
 * The support chat as a side sheet (the till stays behind it; full screen on a phone). The owner talks to the Blink assistant,
 * can ask for a person, and rates a resolved chat. Same conversation as the Blink app. Read by polling (see useSupportChat).
 */
export function SupportChatPanel({ chat, open, setOpen }: { chat: SupportChat; open: boolean; setOpen: (open: boolean) => void }) {
  const { t, language } = useTranslation();
  const tr = t as unknown as (key: string, o?: Record<string, unknown>) => string;
  const { toast } = useToast();
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null);

  const suggest = useCallback((text: string) => setPrefill((p) => ({ text, n: (p?.n ?? 0) + 1 })), []);

  const empty = isEmptyThread(chat.messages);

  const subtitle =
    chat.status === "waiting"
      ? t("support.status.waiting")
      : chat.status === "assigned"
        ? chat.agentName
          ? tr("support.status.assigned", { name: chat.agentName })
          : t("support.status.assigned_unnamed")
        : chat.status === "resolved"
          ? t("support.status.resolved")
          : t("support.status.bot");

  const escalate = async () => {
    const ok = await chat.escalate();
    if (!ok) toast({ variant: "destructive", title: t("support.escalate_failed") });
  };

  const body = () => {
    if (!chat.conversationId) {
      if (chat.loading) {
        return (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t("support.loading")}
          </div>
        );
      }
      if (!chat.online) {
        return (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center" role="status">
            <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="max-w-xs text-sm text-muted-foreground">{t("support.offline_empty")}</p>
          </div>
        );
      }
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
          <p className="max-w-xs text-sm text-muted-foreground">{t("support.load_failed")}</p>
          <Button variant="outline" onClick={chat.retry}>
            {t("support.retry_load")}
          </Button>
        </div>
      );
    }
    if (empty) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
            <Headset className="h-7 w-7" aria-hidden />
          </span>
          <div>
            <p className="text-lg font-bold">{t("support.empty.title")}</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">{t("support.empty.subtitle")}</p>
          </div>
          <ul className="flex w-full max-w-sm flex-col gap-2">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => suggest(tr(`support.suggest.${s}`))}
                  className="w-full rounded-xl border bg-card px-4 py-2.5 text-start text-sm font-medium transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {tr(`support.suggest.${s}`)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    return (
      <SupportMessageList
        messages={chat.messages}
        loading={chat.loading}
        waitingForBot={chat.awaitingReply && chat.status === "bot"}
        agentName={chat.agentName}
        language={language}
        onResend={(id) => void chat.resend(id)}
        footer={chat.showRating ? <SupportRateCard onSubmit={chat.rate} /> : undefined}
      />
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="end"
        className="inset-y-auto top-[var(--vvt,0px)] flex h-[var(--vvh,100dvh)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <div className="flex items-center gap-3 border-b px-4 py-3 pe-12">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            {chat.status === "assigned" ? <UserRound className="h-5 w-5" aria-hidden /> : <Headset className="h-5 w-5" aria-hidden />}
          </span>
          <div className="min-w-0">
            <SheetTitle className="truncate text-base">{t("support.title")}</SheetTitle>
            <SheetDescription className="truncate" role="status">
              {subtitle}
            </SheetDescription>
          </div>
        </div>

        {!chat.online && chat.conversationId && (
          <p className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-xs text-muted-foreground" role="status">
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t("support.offline")}
          </p>
        )}

        {body()}

        {chat.conversationId && (
          <div className="space-y-2 border-t bg-card px-3 py-3">
            {chat.showEscalate && chat.online && (
              <Button variant="outline" size="sm" className="w-full" disabled={chat.escalating} onClick={() => void escalate()}>
                {chat.escalating ? <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden /> : <UserRound className="me-2 h-4 w-4" aria-hidden />}
                {t("support.talk_to_person")}
              </Button>
            )}
            <SupportComposer disabled={!chat.online} sending={chat.sending} prefill={prefill} onSend={chat.send} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
