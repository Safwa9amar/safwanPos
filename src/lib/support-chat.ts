/**
 * Support chat (talk to Blink support: the AI assistant first, then a person), the pure part: message merge,
 * day grouping, rating rule, status line, polling schedule, unread rule. The server rows are the ones the Blink
 * app reads (`/support-chat/*`), so the owner sees the same thread on the till and in the app.
 */

export type ChatStatus = "bot" | "waiting" | "assigned" | "resolved";
export type ChatSender = "user" | "bot" | "agent" | "system";

export interface ChatMessage {
  id: string;
  sender: ChatSender;
  body: string;
  /** ISO time. */
  createdAt: string;
  meta?: Record<string, unknown> | null;
}

/** The server row (snake_case), as `/support-chat` returns it. */
export interface ChatMessageRow {
  id: string;
  sender: ChatSender;
  body: string;
  created_at: string;
  meta?: Record<string, unknown> | null;
}

export const mapMessage = (row: ChatMessageRow): ChatMessage => ({
  id: row.id,
  sender: row.sender,
  body: row.body,
  createdAt: row.created_at,
  meta: row.meta ?? null,
});

/** A bubble not confirmed by the server yet (`tmp-` id). */
export const isPendingMessage = (m: ChatMessage): boolean => m.id.startsWith("tmp-");
/** A bubble whose send failed (tap to retry). */
export const isFailedMessage = (m: ChatMessage): boolean => m.meta?.failed === true;
/** Local stand-in for a server system line (until the poll brings the real one). */
export const isLocalEvent = (m: ChatMessage): boolean => m.id.startsWith("local-");
/** Saved on the server (not an optimistic bubble or a local line). */
export const isServerMessage = (m: ChatMessage): boolean => !isPendingMessage(m) && !isLocalEvent(m);

export type SystemEvent = "escalated" | "assigned" | "resolved" | "rated";

/** What a system line says. Anything unknown reads as "escalated", like the app. */
export function systemEvent(m: ChatMessage): SystemEvent {
  const t = (m.meta as { type?: string } | null | undefined)?.type;
  return t === "assigned" || t === "resolved" || t === "rated" ? t : "escalated";
}

const byTime = (a: ChatMessage, b: ChatMessage) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

/**
 * Merge what the poll returned into the list: by id (no duplicates), the optimistic bubble / local line a real row replaces
 * is dropped (same sender + body, one bubble per real row), saved messages sorted by time, still-unsent bubbles last.
 */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const known = new Map<string, ChatMessage>();
  for (const m of current) known.set(m.id, m);
  const added: ChatMessage[] = [];
  for (const m of incoming) {
    if (known.has(m.id)) continue;
    known.set(m.id, m);
    added.push(m);
  }
  if (added.length === 0) return current;

  // Each new real row replaces at most one optimistic bubble / local line with the same sender and body.
  const replaced = new Set<string>();
  for (const m of added) {
    const twin = current.find((c) => !replaced.has(c.id) && (isPendingMessage(c) || isLocalEvent(c)) && c.sender === m.sender && c.body === m.body);
    if (twin) replaced.add(twin.id);
  }
  const merged = [...current.filter((c) => !replaced.has(c.id)), ...added];
  const saved = merged.filter(isServerMessage).sort(byTime);
  const unsent = merged.filter((m) => !isServerMessage(m));
  // Local lines (the rating just sent) sit where they happened; unsent bubbles stay at the end.
  const local = unsent.filter(isLocalEvent);
  const pending = unsent.filter((m) => !isLocalEvent(m));
  return [...[...saved, ...local].sort(byTime), ...pending];
}

/** The id the next poll continues after: the newest saved message. */
export function cursorOf(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) if (isServerMessage(messages[i])) return messages[i].id;
  return null;
}

/** The last "assigned" line carries the agent's name. */
export function agentNameOf(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.sender === "system" && systemEvent(m) === "assigned") {
      const name = (m.meta as { agentName?: unknown } | null)?.agentName;
      return typeof name === "string" && name.trim() ? name.trim() : null;
    }
  }
  return null;
}

/**
 * The thread was resolved and that resolution is not rated yet: the last `resolved` line is the newest thing in the
 * thread (no `rated` line after it, no new message: writing again reopens the chat). Each resolution asks once.
 */
export function needsRating(status: ChatStatus, messages: ChatMessage[]): boolean {
  if (status !== "resolved") return false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.sender !== "system") return false;
    const type = systemEvent(m);
    if (type === "rated") return false;
    if (type === "resolved") return true;
  }
  return false;
}

/** "Talk to a person" is offered while the assistant handles the chat (or it was resolved): where the server escalates from. */
export const canEscalate = (status: ChatStatus): boolean => status === "bot" || status === "resolved";

export type StatusLine = "bot" | "waiting" | "assigned" | "resolved";
/** Which header line shows. An assigned chat shows the agent's name when known. */
export const statusLine = (status: ChatStatus): StatusLine => status;

/** The status the thread is in after a new system line (the server changes it, the poll's `status` confirms). */
export function statusAfter(status: ChatStatus, m: ChatMessage): ChatStatus {
  if (m.sender !== "system") return status;
  const e = systemEvent(m);
  return e === "escalated" ? "waiting" : e === "assigned" ? "assigned" : e === "resolved" ? "resolved" : status;
}

export interface DayGroup {
  /** Local day, "YYYY-MM-DD". */
  day: string;
  messages: ChatMessage[];
}

export const localDay = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Messages in order, split by local day (a day separator is shown before each group). */
export function groupByDay(messages: ChatMessage[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const m of messages) {
    const day = localDay(m.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.messages.push(m);
    else groups.push({ day, messages: [m] });
  }
  return groups;
}

/** "today" / "yesterday" / a date, from the day keys (`now` is passed in: nothing here reads the clock). */
export function dayLabelKind(day: string, today: string): "today" | "yesterday" | "date" {
  if (day === today) return "today";
  const [y, m, d] = today.split("-").map(Number);
  const yest = new Date(y, m - 1, d - 1);
  return day === localDay(yest.toISOString()) ? "yesterday" : "date";
}

/** An answer the owner has not seen: a message from the assistant or an agent newer than the last time the panel was open. */
export function hasUnread(messages: ChatMessage[], lastSeen: string | null): boolean {
  return messages.some((m) => (m.sender === "bot" || m.sender === "agent") && isServerMessage(m) && (!lastSeen || m.createdAt > lastSeen));
}

export interface PollInput {
  /** The panel is open. */
  panelOpen: boolean;
  /** The browser tab is visible. */
  visible: boolean;
  /** Blink can be reached (not offline). */
  online: boolean;
  /** Signed in as the owner (the only one who may use the chat). */
  enabled: boolean;
  /** No conversation yet: nothing to poll. */
  hasConversation: boolean;
  status: ChatStatus;
  /** A message was just sent and the assistant has not answered yet. */
  awaitingReply: boolean;
  /** Failed polls in a row. */
  failures: number;
}

export const POLL_OPEN_MS = 4_000;
export const POLL_AWAITING_MS = 2_000;
export const POLL_BACKGROUND_MS = 60_000;
export const POLL_MAX_BACKOFF_MS = 60_000;

/**
 * The wait before the next poll, or null to stop. Panel open and tab visible: every 4 s (2 s right after sending, while the
 * assistant answers). Panel closed: every 60 s, only while the chat is not resolved (it feeds the unread dot). Stopped when offline,
 * the tab is hidden, signed out / not the owner. Each failure doubles the wait, up to 60 s.
 */
export function pollDelay(i: PollInput): number | null {
  if (!i.enabled || !i.online || !i.hasConversation || !i.visible) return null;
  let base: number;
  if (i.panelOpen) base = i.awaitingReply ? POLL_AWAITING_MS : POLL_OPEN_MS;
  else if (i.status !== "resolved") base = POLL_BACKGROUND_MS;
  else return null;
  return Math.min(base * 2 ** Math.min(Math.max(i.failures, 0), 6), Math.max(base, POLL_MAX_BACKOFF_MS));
}

/** Nothing said yet (system lines do not count): the panel shows the quick-start topics. */
export const isEmptyThread = (messages: ChatMessage[]): boolean => messages.filter((m) => m.sender !== "system").length === 0;

/** Context sent with a message from the till (strings only, short; never a token or a secret). */
export function deviceContext(input: { version?: string | null; store?: string | null; browser?: string | null; language?: string | null }): Record<string, string> {
  const out: Record<string, string> = { app: "Blink POS" };
  const put = (k: string, v: string | null | undefined) => {
    const s = (v ?? "").trim().slice(0, 200);
    if (s) out[k] = s;
  };
  put("version", input.version);
  put("store", input.store);
  put("browser", input.browser);
  put("language", input.language);
  return out;
}

export type TextPart = { type: "text"; value: string } | { type: "link"; value: string; href: string };

/** Splits a message into text and http(s) links (trailing punctuation stays out of the link). Nothing else becomes a link. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const re = /https?:\/\/[^\s<>"']+/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const raw = m[0];
    const url = raw.replace(/[.,;:!?)\]}،؛؟]+$/u, "");
    if (start > last) parts.push({ type: "text", value: text.slice(last, start) });
    parts.push({ type: "link", value: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
  return parts;
}

const SEEN_PREFIX = "blink-pos:support-seen:";
/** When the owner last had the panel open (ISO), per user; null when never or storage is blocked. */
export function readLastSeen(userId: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(SEEN_PREFIX + userId);
  } catch {
    return null;
  }
}
export function writeLastSeen(userId: string, iso: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(SEEN_PREFIX + userId, iso);
  } catch {
    // Storage blocked: the dot just comes back next time.
  }
}
