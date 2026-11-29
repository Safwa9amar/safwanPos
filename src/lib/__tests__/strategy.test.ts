import { describe, expect, it } from "vitest";
import {
  actionTarget, benchmarkBars, daysLeft, goalPercent, mergeMessages, metricValue,
  neededPerDay, parseGoalInput, stripSuggestionBlock, type AiMessage,
} from "@/lib/strategy";

const msg = (id: string, at: string): AiMessage => ({ id, role: "user", content: id, suggestion: null, created_at: at });

describe("strategy helpers", () => {
  it("routes actions to the POS screen that fixes them", () => {
    expect(actionTarget("restock")).toEqual({ href: "/inventory" });
    expect(actionTarget("bundle")).toEqual({ href: "/packs" });
    expect(actionTarget("hours")).toEqual({ href: "/store" });
    expect(actionTarget("goal")).toEqual({ anchor: "strategy-goal" });
  });
  it("computes goal progress", () => {
    expect(goalPercent(0, 50)).toBe(0);
    expect(goalPercent(1000, 250)).toBe(25);
    expect(goalPercent(1000, 5000)).toBe(100);
    expect(neededPerDay(1000, 400, 2)).toBe(200);
    expect(neededPerDay(1000, 1200, 2)).toBe(0);
  });
  it("counts days left", () => {
    expect(daysLeft([{ is_today: false }, { is_today: true }, { is_today: false }])).toBe(1);
    expect(daysLeft([{ is_today: false }])).toBe(0);
  });
  it("parses goal input", () => {
    expect(parseGoalInput("150 000")).toBe(150000);
    expect(parseGoalInput("1,500.4")).toBe(1500);
    expect(parseGoalInput("abc")).toBeNull();
    expect(parseGoalInput("-5")).toBeNull();
    expect(parseGoalInput("")).toBeNull();
  });
  it("formats metrics and bars", () => {
    const money = (n: number) => `${n} Da`;
    expect(metricValue("rating", 4.26, money)).toBe("4.3 ★");
    expect(metricValue("acceptance_rate", 88.4, money)).toBe("88%");
    expect(metricValue("avg_order_value", 1999.6, money)).toBe("2000 Da");
    expect(benchmarkBars({ you: 5, area: 10 })).toEqual({ you: 50, area: 100 });
    expect(benchmarkBars({ you: 0, area: 0 })).toEqual({ you: 0, area: 0 });
  });
  it("merges chat messages without duplicates, in order", () => {
    const h = [msg("a", "2026-01-01T10:00:00Z")];
    const out = mergeMessages(h, [msg("a", "2026-01-01T10:00:00Z"), msg("b", "2026-01-01T10:01:00Z")]);
    expect(out.map((m) => m.id)).toEqual(["a", "b"]);
  });
  it("strips leftover suggestion blocks", () => {
    expect(stripSuggestionBlock('Hi <<SUGGESTION>>{"kind":"x"}<<END>> there')).toBe("Hi  there");
  });
});
