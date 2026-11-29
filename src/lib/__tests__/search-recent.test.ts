import { describe, expect, it } from "vitest";

import {
  RECENT_MAX,
  pushRecentPage,
  pushRecentRecord,
  readRecentPages,
  readRecentRecords,
} from "@/lib/search-recent";

function memory(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const broken = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};
const rec = (id: string, kind = "product") => ({ kind, id, title: `T${id}`, href: `/x/${id}` });

describe("recent pages", () => {
  it("puts the newest first, dedupes and caps at 5", () => {
    const s = memory();
    for (const h of ["/a", "/b", "/c", "/d", "/e", "/f"]) pushRecentPage(h, s);
    expect(readRecentPages(s)).toEqual(["/f", "/e", "/d", "/c", "/b"]);
    pushRecentPage("/d", s);
    expect(readRecentPages(s)).toEqual(["/d", "/f", "/e", "/c", "/b"]);
    expect(readRecentPages(s)).toHaveLength(RECENT_MAX);
  });
  it("survives corrupt data and a blocked store", () => {
    expect(readRecentPages(memory({ "blink.pos.search.recent.pages": "{nope" }))).toEqual([]);
    expect(readRecentPages(broken)).toEqual([]);
    expect(() => pushRecentPage("/a", broken)).not.toThrow();
  });
});

describe("recent records", () => {
  it("dedupes by kind+id, newest first, max 5", () => {
    const s = memory();
    for (let i = 1; i <= 6; i++) pushRecentRecord(rec(String(i)), s);
    pushRecentRecord(rec("3"), s);
    pushRecentRecord(rec("3", "customer"), s);
    const ids = readRecentRecords(s).map((r) => `${r.kind}:${r.id}`);
    expect(ids).toEqual(["customer:3", "product:3", "product:6", "product:5", "product:4"]);
  });
  it("drops malformed entries", () => {
    const s = memory({ "blink.pos.search.recent.records": JSON.stringify([rec("1"), { id: 2 }, "x"]) });
    expect(readRecentRecords(s)).toHaveLength(1);
  });
});
