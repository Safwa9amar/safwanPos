import { describe, expect, it } from "vitest";

import en from "@/locales/en/support.json";
import fr from "@/locales/fr/support.json";
import ar from "@/locales/ar/support.json";
import {
  agentNameOf,
  canEscalate,
  cursorOf,
  dayLabelKind,
  deviceContext,
  groupByDay,
  hasUnread,
  linkify,
  mapMessage,
  mergeMessages,
  needsRating,
  pollDelay,
  systemEvent,
  type ChatMessage,
  type PollInput,
} from "@/lib/support-chat";

const msg = (id: string, sender: ChatMessage["sender"], body: string, at: string, meta?: Record<string, unknown>): ChatMessage => ({ id, sender, body, createdAt: at, meta: meta ?? null });
const sys = (id: string, type: string, at: string, extra: Record<string, unknown> = {}) => msg(id, "system", type, at, { type, ...extra });

describe("mergeMessages", () => {
  it("adds new rows by id, never twice, in time order", () => {
    const a = [msg("1", "user", "hi", "2026-01-01T10:00:00Z")];
    const merged = mergeMessages(a, [msg("3", "bot", "later", "2026-01-01T10:00:09Z"), msg("2", "bot", "hello", "2026-01-01T10:00:02Z"), msg("1", "user", "hi", "2026-01-01T10:00:00Z")]);
    expect(merged.map((m) => m.id)).toEqual(["1", "2", "3"]);
    expect(mergeMessages(merged, [msg("2", "bot", "hello", "2026-01-01T10:00:02Z")])).toBe(merged);
  });

  it("replaces the optimistic bubble by its saved row, once per row", () => {
    const tmp1 = msg("tmp-1", "user", "same", "2026-01-01T10:00:01Z");
    const tmp2 = msg("tmp-2", "user", "same", "2026-01-01T10:00:02Z");
    const merged = mergeMessages([tmp1, tmp2], [msg("s1", "user", "same", "2026-01-01T10:00:03Z")]);
    expect(merged.map((m) => m.id)).toEqual(["s1", "tmp-2"]);
  });

  it("keeps unsent bubbles at the end, even when a reply lands after them", () => {
    const merged = mergeMessages([msg("1", "user", "a", "2026-01-01T10:00:00Z"), msg("tmp-9", "user", "b", "2026-01-01T10:00:01Z")], [msg("2", "bot", "r", "2026-01-01T10:00:05Z")]);
    expect(merged.map((m) => m.id)).toEqual(["1", "2", "tmp-9"]);
  });

  it("a local line is replaced by the server's own line", () => {
    const local = msg("local-rated-1", "system", "rated", "2026-01-01T10:00:00Z", { type: "rated", rating: 5 });
    const merged = mergeMessages([local], [msg("s9", "system", "rated", "2026-01-01T10:00:01Z", { type: "rated", rating: 5 })]);
    expect(merged.map((m) => m.id)).toEqual(["s9"]);
  });

  it("maps the server row", () => {
    expect(mapMessage({ id: "1", sender: "agent", body: "x", created_at: "2026-01-01T00:00:00Z" })).toEqual({ id: "1", sender: "agent", body: "x", createdAt: "2026-01-01T00:00:00Z", meta: null });
  });
});

describe("cursor and agent", () => {
  it("the cursor is the newest saved message, not a pending bubble", () => {
    expect(cursorOf([msg("a", "user", "x", "2026-01-01T10:00:00Z"), msg("tmp-1", "user", "y", "2026-01-01T10:00:01Z")])).toBe("a");
    expect(cursorOf([])).toBeNull();
  });
  it("the agent name comes from the last assigned line", () => {
    const list = [sys("1", "assigned", "2026-01-01T10:00:00Z", { agentName: "Sara" }), sys("2", "assigned", "2026-01-01T11:00:00Z", { agentName: " Karim " })];
    expect(agentNameOf(list)).toBe("Karim");
    expect(agentNameOf([sys("1", "escalated", "2026-01-01T10:00:00Z")])).toBeNull();
  });
  it("an unknown system line reads as escalated", () => {
    expect(systemEvent(msg("1", "system", "x", "2026-01-01T10:00:00Z"))).toBe("escalated");
  });
});

describe("needsRating", () => {
  const user = msg("u", "user", "help", "2026-01-01T10:00:00Z");
  const resolved = sys("r", "resolved", "2026-01-01T10:05:00Z");
  it("asks once after a resolution", () => {
    expect(needsRating("resolved", [user, resolved])).toBe(true);
  });
  it("not when rated, not when the owner wrote again, not when not resolved", () => {
    expect(needsRating("resolved", [user, resolved, sys("t", "rated", "2026-01-01T10:06:00Z")])).toBe(false);
    expect(needsRating("resolved", [user, resolved, msg("u2", "user", "again", "2026-01-01T10:07:00Z")])).toBe(false);
    expect(needsRating("bot", [user, resolved])).toBe(false);
    expect(needsRating("resolved", [user])).toBe(false);
  });
  it("a second resolution asks again", () => {
    expect(needsRating("resolved", [resolved, sys("t", "rated", "2026-01-01T10:06:00Z"), user, sys("r2", "resolved", "2026-01-02T10:00:00Z")])).toBe(true);
  });
});

describe("escalation", () => {
  it("the person button shows while the assistant has the chat, or after a resolution", () => {
    expect(canEscalate("bot")).toBe(true);
    expect(canEscalate("resolved")).toBe(true);
    expect(canEscalate("waiting")).toBe(false);
    expect(canEscalate("assigned")).toBe(false);
  });
});

describe("days", () => {
  it("splits a thread by local day", () => {
    const a = new Date(2026, 0, 5, 23, 50).toISOString();
    const b = new Date(2026, 0, 6, 0, 10).toISOString();
    const c = new Date(2026, 0, 6, 9, 0).toISOString();
    const groups = groupByDay([msg("1", "user", "a", a), msg("2", "bot", "b", b), msg("3", "bot", "c", c)]);
    expect(groups.map((g) => [g.day, g.messages.length])).toEqual([
      ["2026-01-05", 1],
      ["2026-01-06", 2],
    ]);
  });
  it("labels today, yesterday, other days", () => {
    expect(dayLabelKind("2026-03-01", "2026-03-01")).toBe("today");
    expect(dayLabelKind("2026-02-28", "2026-03-01")).toBe("yesterday");
    expect(dayLabelKind("2026-02-20", "2026-03-01")).toBe("date");
  });
});

describe("unread dot", () => {
  const list = [msg("1", "user", "q", "2026-01-01T10:00:00Z"), msg("2", "bot", "a", "2026-01-01T10:00:05Z")];
  it("a bot or agent message newer than the last visit", () => {
    expect(hasUnread(list, "2026-01-01T10:00:01Z")).toBe(true);
    expect(hasUnread(list, "2026-01-01T10:00:05Z")).toBe(false);
    expect(hasUnread(list, null)).toBe(true);
  });
  it("my own messages, system lines and unsent bubbles never count", () => {
    expect(hasUnread([msg("1", "user", "q", "2026-01-01T10:00:00Z"), sys("2", "resolved", "2026-01-01T10:00:05Z"), msg("tmp-1", "bot", "x", "2026-01-01T10:00:09Z")], "2026-01-01T09:00:00Z")).toBe(false);
  });
});

describe("pollDelay", () => {
  const base: PollInput = { panelOpen: true, visible: true, online: true, enabled: true, hasConversation: true, status: "bot", awaitingReply: false, failures: 0 };
  it("every 4 s with the panel open, 2 s while the assistant answers", () => {
    expect(pollDelay(base)).toBe(4000);
    expect(pollDelay({ ...base, awaitingReply: true })).toBe(2000);
  });
  it("every 60 s in the background until the chat is resolved", () => {
    expect(pollDelay({ ...base, panelOpen: false })).toBe(60000);
    expect(pollDelay({ ...base, panelOpen: false, status: "waiting" })).toBe(60000);
    expect(pollDelay({ ...base, panelOpen: false, status: "resolved" })).toBeNull();
    expect(pollDelay({ ...base, status: "resolved" })).toBe(4000);
  });
  it("stops when offline, hidden, signed out, not the owner or without a conversation", () => {
    for (const off of [{ online: false }, { visible: false }, { enabled: false }, { hasConversation: false }]) expect(pollDelay({ ...base, ...off })).toBeNull();
  });
  it("backs off on errors up to a minute", () => {
    expect(pollDelay({ ...base, failures: 1 })).toBe(8000);
    expect(pollDelay({ ...base, failures: 3 })).toBe(32000);
    expect(pollDelay({ ...base, failures: 9 })).toBe(60000);
    expect(pollDelay({ ...base, panelOpen: false, failures: 5 })).toBe(60000);
  });
});

describe("text helpers", () => {
  it("makes http(s) links and keeps punctuation out of them", () => {
    expect(linkify("see https://blink.dz/help, ok")).toEqual([
      { type: "text", value: "see " },
      { type: "link", value: "https://blink.dz/help", href: "https://blink.dz/help" },
      { type: "text", value: ", ok" },
    ]);
    expect(linkify("javascript:alert(1) and plain")).toEqual([{ type: "text", value: "javascript:alert(1) and plain" }]);
  });
  it("device context is short strings only", () => {
    const c = deviceContext({ store: "  Baraka ", browser: "x".repeat(500), version: null, language: "ar" });
    expect(c).toEqual({ app: "Blink POS", store: "Baraka", browser: "x".repeat(200), language: "ar" });
  });
});

describe("support.json", () => {
  it("has the same keys in en, fr and ar", () => {
    const keys = Object.keys(en).sort();
    expect(Object.keys(fr).sort()).toEqual(keys);
    expect(Object.keys(ar).sort()).toEqual(keys);
  });
});
