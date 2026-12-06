"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bot, Check, Loader2, Send, X } from "lucide-react";

import { sendChatMessage } from "@/app/strategy/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { suggestionStatusCall } from "@/lib/offline/reports-calls";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { mergeMessages, stripSuggestionBlock, type AiMessage, type Suggestion } from "@/lib/strategy";
import { updateSuggestion } from "@/app/strategy/actions";
import { cn } from "@/lib/utils";
import { suggestionKindKey, suggestionTarget } from "./suggestion-utils";

const PROMPTS = ["prompt_slow_days", "prompt_prices", "prompt_restock", "prompt_rating", "prompt_weekend"] as const;

export function SuggestionCard({
  suggestion,
  onChange,
  messageId,
}: {
  suggestion: Suggestion;
  onChange?: (s: Suggestion) => void;
  /** The chat message that carries it (its saved copy is updated too). */
  messageId?: string;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queueApiCall = useQueueApiCall();
  const [busy, setBusy] = useState<"applied" | "dismissed" | null>(null);
  const target = suggestionTarget(suggestion.kind);

  const set = async (status: "applied" | "dismissed") => {
    setBusy(status);
    // Online it is today's server action; offline it is saved on this PC and sent later (the card changes at once either way).
    const res = await queueApiCall({ ...suggestionStatusCall(suggestion, status, messageId), direct: () => updateSuggestion(suggestion.id, status) });
    setBusy(null);
    if (res.status === "failed") {
      toast({ variant: "destructive", title: t("strategy.suggestion_failed"), description: res.error });
      return;
    }
    const answer = res.status === "done" ? (res.result as { suggestion?: Suggestion }).suggestion : undefined;
    onChange?.(answer ?? { ...suggestion, status });
    if (res.status === "queued") toast({ title: t("reports.savedOffline"), description: t("reports.savedOfflineDescription") });
  };

  return (
    <div className="mt-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <Badge variant="secondary">{t(suggestionKindKey(suggestion.kind) as never)}</Badge>
        {suggestion.status === "applied" && (
          <span className="flex items-center gap-1 text-xs font-medium text-success">
            <Check className="h-3 w-3" />
            {t("strategy.applied")}
          </span>
        )}
        {suggestion.status === "dismissed" && (
          <span className="text-xs text-muted-foreground">{t("strategy.suggestion_dismissed")}</span>
        )}
      </div>
      <p className="text-sm font-semibold"><bdi>{suggestion.title}</bdi></p>
      <p dir="auto" className="mt-1 whitespace-pre-wrap text-start text-sm text-muted-foreground">{suggestion.body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {suggestion.status === "new" && (
          <>
            <Button size="sm" disabled={!!busy} onClick={() => set("applied")}>
              {busy === "applied" ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Check className="me-2 h-4 w-4" />}
              {t("strategy.mark_applied")}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => set("dismissed")}>
              {busy === "dismissed" ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <X className="me-2 h-4 w-4" />}
              {t("strategy.dismiss")}
            </Button>
          </>
        )}
        {target && (
          <Button size="sm" variant="outline" asChild>
            <Link href={target}>{t("strategy.cta_open")}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

export function BlinkAiChat({
  messages: saved,
  historyFailed,
  onSent,
}: {
  /** The saved conversation (`reports.strategy.chat`). */
  messages: AiMessage[];
  historyFailed: boolean;
  /** Called after a message was answered (the page refreshes the saved conversation). */
  onSent?: () => void;
}) {
  const { t } = useTranslation();
  // Messages exchanged in this visit, until the saved conversation includes them.
  const [extra, setExtra] = useState<AiMessage[]>([]);
  const messages = mergeMessages(saved, extra);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, sending]);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    setPendingText(text);
    setDraft("");
    const res = await sendChatMessage(text);
    setSending(false);
    setPendingText(null);
    if (res.ok) {
      setExtra((m) => mergeMessages(m, res.messages));
      onSent?.();
    } else {
      // The server saves nothing on failure: hand the question back to retry.
      setDraft(text);
      setError(res.code === "400" || res.code === undefined ? t("strategy.ai_unavailable") : res.error);
    }
  };

  const patchSuggestion = (s: Suggestion) =>
    setExtra((m) => m.map((x) => (x.suggestion?.id === s.id ? { ...x, suggestion: s } : x)));

  return (
    <Card className="flex min-w-0 h-[calc(100dvh-15rem)] min-h-[420px] flex-col">
      <div className="flex items-center gap-3 border-b p-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold">{t("strategy.ai_title")}</p>
          <p className="text-xs text-muted-foreground">{t("strategy.ai_subtitle")}</p>
        </div>
      </div>

      <CardContent className="flex-1 space-y-3 overflow-y-auto p-4">
        {historyFailed && (
          <Alert variant="destructive">
            <AlertDescription>{t("strategy.history_failed")}</AlertDescription>
          </Alert>
        )}
        {messages.length === 0 && !pendingText && (
          <div className="space-y-3">
            <Bubble role="assistant">{t("strategy.ai_welcome")}</Bubble>
            <OnlineOnly>
              <div className="flex flex-wrap gap-2">
                {PROMPTS.map((k) => (
                  <Button key={k} size="sm" variant="outline" disabled={sending} onClick={() => send(t(`strategy.${k}`))}>
                    {t(`strategy.${k}`)}
                  </Button>
                ))}
              </div>
            </OnlineOnly>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role}>
            <span dir="auto" className="block whitespace-pre-wrap text-start">{stripSuggestionBlock(m.content)}</span>
            {m.suggestion && <SuggestionCard suggestion={m.suggestion} messageId={m.id} onChange={patchSuggestion} />}
          </Bubble>
        ))}
        {pendingText && <Bubble role="user">{pendingText}</Bubble>}
        {sending && (
          <Bubble role="assistant">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("strategy.sending")}
            </span>
          </Bubble>
        )}
        <div ref={bottomRef} />
      </CardContent>

      {/* Blink AI answers: the composer needs the internet (the saved conversation above stays readable). */}
      <OnlineOnly>
        <div className="space-y-2 border-t p-3">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex items-end gap-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
              maxLength={2000}
              rows={2}
              placeholder={t("strategy.ai_placeholder")}
              className="min-h-0 resize-none"
              disabled={sending}
            />
            <Button onClick={() => send(draft)} disabled={sending || !draft.trim()} aria-label={t("strategy.send")}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 rtl:-scale-x-100" />}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("strategy.ai_hint")}</p>
        </div>
      </OnlineOnly>
    </Card>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
  const mine = role === "user";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm text-start",
          mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
        )}
      >
        {children}
      </div>
    </div>
  );
}
