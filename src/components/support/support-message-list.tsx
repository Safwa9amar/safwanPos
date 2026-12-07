"use client";

import { ArrowDown, Loader2, RotateCw } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useTranslation } from "@/hooks/use-translation";
import {
  dayLabelKind,
  groupByDay,
  isFailedMessage,
  isPendingMessage,
  linkify,
  localDay,
  systemEvent,
  type ChatMessage,
} from "@/lib/support-chat";
import { cn } from "@/lib/utils";

const NEAR_BOTTOM_PX = 80;

function Linkified({ text }: { text: string }) {
  return (
    <>
      {linkify(text).map((p, i) =>
        p.type === "link" ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2" dir="ltr">
            {p.value}
          </a>
        ) : (
          // The assistant writes **bold**: show it as bold, never as raw stars.
          <Fragment key={i}>
            {p.value.split(/\*\*([^*\n]+)\*\*/g).map((seg, k) => (k % 2 ? <strong key={k}>{seg}</strong> : <Fragment key={k}>{seg.replace(/\*\*/g, "")}</Fragment>))}
          </Fragment>
        )
      )}
    </>
  );
}

/**
 * The thread: day separators, my / assistant / agent bubbles, system lines. Stays on the newest message unless the owner scrolled
 * up (then a "New messages" pill brings them down). `footer` (the rating card) sits under the last message.
 */
export function SupportMessageList({
  messages,
  loading,
  waitingForBot,
  agentName,
  language,
  onResend,
  footer,
}: {
  messages: ChatMessage[];
  loading: boolean;
  /** Show the assistant "typing…" bubble. */
  waitingForBot: boolean;
  agentName: string | null;
  language: string;
  onResend: (id: string) => void;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastCount = useRef(0);
  const [pill, setPill] = useState(false);
  const [today, setToday] = useState("");
  // Bubbles already there when the list opened do not animate; later ones fade up.
  const [baseline, setBaseline] = useState<Set<string> | null>(null);

  useEffect(() => {
    setToday(localDay(new Date().toISOString()));
  }, [messages.length]);

  useEffect(() => {
    if (baseline === null && !loading) setBaseline(new Set(messages.map((m) => m.id)));
  }, [baseline, loading, messages]);

  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setPill(false);
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current) setPill(false);
  };

  // New content: follow it when at the bottom or when it is my own message; otherwise offer the pill.
  useEffect(() => {
    const grew = messages.length > lastCount.current;
    const first = lastCount.current === 0;
    lastCount.current = messages.length;
    const mine = messages[messages.length - 1]?.sender === "user";
    if (first || atBottom.current || (grew && mine)) toBottom();
    else if (grew) setPill(true);
  }, [messages, toBottom]);

  useEffect(() => {
    if ((waitingForBot || footer) && atBottom.current) toBottom();
  }, [waitingForBot, footer, toBottom]);

  const groups = useMemo(() => groupByDay(messages), [messages]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(language, { day: "numeric", month: "long", year: "numeric" }), [language]);
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }), [language]);
  const dayLabel = (day: string, sample: string) => {
    const kind = today ? dayLabelKind(day, today) : "date";
    return kind === "today" ? t("support.day.today") : kind === "yesterday" ? t("support.day.yesterday") : dayFmt.format(new Date(sample));
  };

  const systemLabel = (m: ChatMessage) => {
    const e = systemEvent(m);
    if (e === "assigned") return t("support.event.assigned", { name: (m.meta as { agentName?: string } | null)?.agentName ?? t("support.agent") });
    if (e === "resolved") return t("support.event.resolved");
    if (e === "rated") return t("support.event.rated", { stars: "★".repeat(Math.max(0, Math.min(5, Number((m.meta as { rating?: unknown } | null)?.rating) || 0))) });
    return t("support.event.escalated");
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full space-y-1 overflow-y-auto overscroll-contain px-3 py-4" role="log" aria-live="polite" aria-relevant="additions">
        {groups.map((g) => (
          <Fragment key={g.day}>
            <div className="flex justify-center py-2">
              <span className="rounded-full bg-muted px-3 py-0.5 text-xs font-medium text-muted-foreground">{dayLabel(g.day, g.messages[0].createdAt)}</span>
            </div>
            {g.messages.map((m, i) => {
              const animate = baseline !== null && !baseline.has(m.id);
              if (m.sender === "system") {
                return (
                  <div key={m.id} className={cn("flex justify-center py-1", animate && "animate-fade-up")}>
                    <span className="rounded-full bg-muted px-3 py-1 text-center text-xs text-muted-foreground">{systemLabel(m)}</span>
                  </div>
                );
              }
              const mine = m.sender === "user";
              const pending = isPendingMessage(m) && !isFailedMessage(m);
              const failed = isFailedMessage(m);
              const prev = g.messages[i - 1];
              const showName = !mine && prev?.sender !== m.sender;
              return (
                <div key={m.id} className={cn("flex flex-col pt-1", mine ? "items-end" : "items-start", animate && "animate-fade-up")}>
                  {showName && <span className="mb-0.5 px-1 text-xs font-semibold text-muted-foreground">{m.sender === "bot" ? t("support.assistant") : (agentName ?? t("support.agent"))}</span>}
                  <div
                    dir="auto"
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                      mine ? "rounded-ee-md bg-primary text-primary-foreground" : "rounded-es-md bg-muted text-foreground",
                      (pending || failed) && "opacity-70",
                      failed && "ring-1 ring-destructive"
                    )}
                  >
                    <Linkified text={m.body} />
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
                    {failed ? (
                      <button type="button" onClick={() => onResend(m.id)} className="inline-flex items-center gap-1 font-medium text-destructive hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <RotateCw className="h-3 w-3" aria-hidden />
                        {t("support.failed")}
                      </button>
                    ) : pending ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                        {t("support.sending")}
                      </span>
                    ) : (
                      <time dateTime={m.createdAt}>{timeFmt.format(new Date(m.createdAt))}</time>
                    )}
                  </div>
                </div>
              );
            })}
          </Fragment>
        ))}
        {waitingForBot && (
          <div className="flex items-start pt-1 animate-fade-up" role="status">
            <div className="flex items-center gap-1 rounded-2xl rounded-es-md bg-muted px-3.5 py-3">
              <span className="sr-only">{t("support.typing")}</span>
              {[0, 1, 2].map((d) => (
                <span key={d} aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/70" style={{ animationDelay: `${d * 160}ms` }} />
              ))}
            </div>
          </div>
        )}
        {footer && <div className="pt-3">{footer}</div>}
      </div>
      {pill && (
        <button
          type="button"
          onClick={toBottom}
          className="absolute inset-x-0 bottom-3 mx-auto inline-flex w-fit items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg animate-fade-up focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden />
          {t("support.new_messages")}
        </button>
      )}
    </div>
  );
}
