"use client";

import { SendHorizonal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { OnlineOnly } from "@/components/offline/online-only";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";

const MAX_HEIGHT_PX = 140;
const MAX_LENGTH = 4000;

/**
 * The message box of the support chat. Needs the internet (`<OnlineOnly>`: support messages are never queued in the offline outbox).
 * Enter sends, Shift+Enter adds a line; Enter stops here so the till behind never sees it. `prefill` (a quick-start topic)
 * fills the box. It is plain text: it never opens the on-screen number pad.
 */
export function SupportComposer({ disabled, sending, prefill, onSend }: { disabled: boolean; sending: boolean; prefill: { text: string; n: number } | null; onSend: (text: string) => Promise<boolean> }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!prefill) return;
    setText(prefill.text);
    const el = box.current;
    if (el) {
      el.focus();
      requestAnimationFrame(() => el.setSelectionRange(prefill.text.length, prefill.text.length));
    }
  }, [prefill]);

  // Grows with the text, up to a few lines.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  const canSend = !disabled && !sending && text.trim().length > 0;
  const submit = async () => {
    if (!canSend) return;
    const body = text;
    setText("");
    const ok = await onSend(body);
    if (!ok) setText(body);
    box.current?.focus();
  };

  return (
    <OnlineOnly>
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          dir="auto"
          rows={1}
          value={text}
          maxLength={MAX_LENGTH}
          disabled={disabled}
          autoFocus
          enterKeyHint="send"
          aria-label={t("support.input.label")}
          placeholder={t("support.input.placeholder")}
          title={t("support.send_hint")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter is the composer's: it sends here and goes no further (the till's confirm never sees it).
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="min-h-10 flex-1 resize-none rounded-2xl border border-input bg-background px-3.5 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
        />
        <Button type="button" size="icon" className="h-10 w-10 shrink-0 rounded-full" disabled={!canSend} onClick={() => void submit()} aria-label={t("support.send")} title={t("support.send")}>
          <SendHorizonal className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
        </Button>
      </div>
    </OnlineOnly>
  );
}
