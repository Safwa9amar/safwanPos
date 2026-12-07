"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { escalateSupportConversation, openSupportConversation, pollSupportMessages, rateSupportConversation, sendSupportMessage } from "@/app/support/actions";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useSync } from "@/context/sync-context";
import {
  agentNameOf,
  canEscalate,
  cursorOf,
  deviceContext,
  hasUnread,
  isFailedMessage,
  isPendingMessage,
  isServerMessage,
  mapMessage,
  mergeMessages,
  needsRating,
  pollDelay,
  readLastSeen,
  writeLastSeen,
  type ChatMessage,
  type ChatStatus,
} from "@/lib/support-chat";

/** How long the "typing…" line waits for the assistant before giving up (the poll still brings the answer). */
const AWAIT_MAX_MS = 60_000;

/**
 * The owner's support conversation (the same thread the Blink app shows for the merchant), kept in memory and read by polling:
 * every 4 s while the panel is open and the tab visible, every 60 s in the background while the chat is not resolved (for the
 * unread dot), nothing when offline, hidden, signed out or not the owner. Messages are merged by id; a sent bubble shows at once
 * and is swapped for the saved row. The only thing kept on the device is when the owner last had the panel open (per user).
 */
export function useSupportChat(panelOpen: boolean) {
  const { user } = useAuth();
  const { state: sync } = useSync();
  const { language } = useLanguage();

  const userId = user?.id ?? null;
  const enabled = !!userId && user?.posRole === "owner";
  const online = sync.connectivity !== "offline" && !(typeof navigator !== "undefined" && navigator.onLine === false);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [status, setStatus] = useState<ChatStatus>("bot");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [failures, setFailures] = useState(0);
  const [pollTick, setPollTick] = useState(0);
  const [visible, setVisible] = useState(true);
  const [lastSeen, setLastSeen] = useState<string | null>(null);

  const conversationRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const statusRef = useRef<ChatStatus>("bot");
  const loadingRef = useRef(false);
  const pollingRef = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Whose thread this is: another user (or leaving the owner role) drops it.
  const owned = useRef<string | null>(null);
  useEffect(() => {
    const mine = enabled ? userId : null;
    if (owned.current === mine) return;
    owned.current = mine;
    conversationRef.current = null;
    messagesRef.current = [];
    setConversationId(null);
    setMessages([]);
    setStatus("bot");
    setLoadError(false);
    setAwaitingReply(false);
    setFailures(0);
    setLastSeen(mine ? readLastSeen(mine) : null);
  }, [enabled, userId]);

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState !== "hidden");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (online) setLoadError(false);
  }, [online]);

  const apply = useCallback((rows: Parameters<typeof mapMessage>[0][], nextStatus: ChatStatus) => {
    const incoming = rows.map(mapMessage);
    setMessages((prev) => mergeMessages(prev, incoming));
    setStatus(nextStatus);
    if (incoming.some((m) => m.sender !== "user")) setAwaitingReply(false);
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setLoadError(false);
    const who = owned.current;
    const r = await openSupportConversation(language);
    loadingRef.current = false;
    setLoading(false);
    if (owned.current !== who) return;
    if (!r.ok) {
      setLoadError(true);
      return;
    }
    conversationRef.current = r.conversation.id;
    setConversationId(r.conversation.id);
    setFailures(0);
    apply(r.messages, r.conversation.status);
  }, [apply, language]);

  // Open the chat the first time the panel opens; later (background) only for an owner who has opened it before, so the
  // dot works without creating a conversation for owners who never used the chat.
  useEffect(() => {
    if (!enabled || !online || conversationId || loading || loadError) return;
    if (panelOpen || lastSeen) void load();
  }, [enabled, online, conversationId, loading, loadError, panelOpen, lastSeen, load]);

  const pollOnce = useCallback(async () => {
    const id = conversationRef.current;
    if (!id || pollingRef.current) return;
    pollingRef.current = true;
    try {
      const r = await pollSupportMessages(id, cursorOf(messagesRef.current));
      if (conversationRef.current !== id) return;
      if (!r.ok) {
        setFailures((n) => n + 1);
        return;
      }
      setFailures(0);
      apply(r.messages, r.status);
    } finally {
      pollingRef.current = false;
      setPollTick((n) => n + 1);
    }
  }, [apply]);

  const delay = pollDelay({ panelOpen, visible, online, enabled, hasConversation: !!conversationId, status, awaitingReply, failures });
  useEffect(() => {
    if (delay === null) return;
    const id = window.setTimeout(() => void pollOnce(), delay);
    return () => window.clearTimeout(id);
  }, [delay, pollTick, pollOnce]);

  // Back on the screen, or reconnected: read what came meanwhile at once.
  useEffect(() => {
    if (enabled && online && visible && conversationId) void pollOnce();
  }, [enabled, online, visible, conversationId, panelOpen, pollOnce]);

  useEffect(() => {
    if (!awaitingReply) return;
    const id = window.setTimeout(() => setAwaitingReply(false), AWAIT_MAX_MS);
    return () => window.clearTimeout(id);
  }, [awaitingReply]);

  // The panel is open: everything loaded counts as seen (judged by the server's times, not this PC's clock).
  useEffect(() => {
    if (!panelOpen || !enabled || !userId) return;
    let newest: string | null = null;
    for (const m of messages) if (isServerMessage(m) && (!newest || m.createdAt > newest)) newest = m.createdAt;
    const seen = newest ?? lastSeen ?? new Date().toISOString();
    if (seen === lastSeen) return;
    writeLastSeen(userId, seen);
    setLastSeen(seen);
  }, [panelOpen, enabled, userId, messages, lastSeen]);

  const unread = enabled && !panelOpen && hasUnread(messages, lastSeen);

  const deliver = useCallback(
    async (msg: ChatMessage) => {
      const id = conversationRef.current;
      const fail = () => setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, meta: { ...m.meta, failed: true } } : m)));
      if (!id) return fail();
      if (statusRef.current === "bot" || statusRef.current === "resolved") setAwaitingReply(true);
      // Till context goes with the first message of the thread only.
      const first = !messagesRef.current.some((m) => m.sender === "user" && isServerMessage(m));
      const ctx = first
        ? deviceContext({
            store: user?.store?.name,
            browser: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 160) : null,
            language,
          })
        : undefined;
      const r = await sendSupportMessage(id, msg.body, ctx);
      if (conversationRef.current !== id) return;
      if (!r.ok) {
        setAwaitingReply(false);
        fail();
        return;
      }
      setMessages((prev) => mergeMessages(prev.filter((m) => m.id !== msg.id), [mapMessage(r.message)]));
      // Writing in a resolved chat reopens it with the assistant (what the server does).
      if (statusRef.current === "resolved") setStatus("bot");
      setPollTick((n) => n + 1);
    },
    [language, user?.store?.name]
  );

  const send = useCallback(
    async (text: string): Promise<boolean> => {
      const body = text.trim();
      if (!body || !conversationRef.current) return false;
      seq.current += 1;
      const optimistic: ChatMessage = { id: `tmp-${Date.now()}-${seq.current}`, sender: "user", body, createdAt: new Date().toISOString() };
      setMessages((prev) => [...prev, optimistic]);
      await deliver(optimistic);
      return true;
    },
    [deliver]
  );

  const resend = useCallback(
    async (messageId: string) => {
      const msg = messagesRef.current.find((m) => m.id === messageId);
      if (!msg || !isFailedMessage(msg)) return;
      const { failed: _failed, ...meta } = msg.meta ?? {};
      void _failed;
      const retried: ChatMessage = { ...msg, createdAt: new Date().toISOString(), meta: Object.keys(meta).length ? meta : null };
      setMessages((prev) => [...prev.filter((m) => m.id !== messageId), retried]);
      await deliver(retried);
    },
    [deliver]
  );

  const escalate = useCallback(async (): Promise<boolean> => {
    const id = conversationRef.current;
    if (!id) return false;
    if (escalating || statusRef.current === "waiting" || statusRef.current === "assigned") return true;
    setEscalating(true);
    const r = await escalateSupportConversation(id);
    setEscalating(false);
    if (!r.ok) return false;
    setStatus("waiting");
    setAwaitingReply(false);
    setPollTick((n) => n + 1);
    return true;
  }, [escalating]);

  const rate = useCallback(async (rating: number, comment?: string): Promise<boolean> => {
    const id = conversationRef.current;
    if (!id) return false;
    const r = await rateSupportConversation(id, rating, comment);
    if (!r.ok) return false;
    // The "rated" line shows now; the server's own line replaces it on the next poll.
    const local: ChatMessage = { id: `local-rated-${Date.now()}`, sender: "system", body: "rated", createdAt: new Date().toISOString(), meta: { type: "rated", rating } };
    setMessages((prev) => [...prev, local]);
    return true;
  }, []);

  const retry = useCallback(() => {
    setLoadError(false);
    if (conversationRef.current) void pollOnce();
  }, [pollOnce]);

  const agentName = useMemo(() => agentNameOf(messages), [messages]);
  const showRating = useMemo(() => needsRating(status, messages), [status, messages]);
  const sending = useMemo(() => messages.some((m) => isPendingMessage(m) && !isFailedMessage(m)), [messages]);

  return {
    enabled,
    online,
    conversationId,
    status,
    messages,
    agentName,
    loading,
    loadError,
    sending,
    awaitingReply,
    escalating,
    showRating,
    showEscalate: !!conversationId && canEscalate(status),
    unread,
    send,
    resend,
    escalate,
    rate,
    retry,
  };
}

export type SupportChat = ReturnType<typeof useSupportChat>;
