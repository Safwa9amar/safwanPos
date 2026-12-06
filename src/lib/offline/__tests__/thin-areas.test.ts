import { describe, expect, it, vi } from "vitest";

import { THIN_AREAS, SHELL_WARM_PATHS, STATIC_SIBLINGS, shellCacheable, shellKeyOf } from "@/lib/offline/thin-pages";
import { core } from "@/lib/offline/thin/core";
import { settings } from "@/lib/offline/thin/settings";
import { WARM_CONCURRENCY, warmShells } from "@/lib/offline/warm-shells";
import { ONLINE_ONLY_CONTROLS } from "@/lib/offline/online-only-controls";
import { AREA_RESOURCES } from "@/locales/areas";

describe("thin pages are registered per area", () => {
  it("has one file per area, each with list, items and warm", () => {
    expect(Object.keys(THIN_AREAS).sort()).toEqual(["core", "repairs", "reports", "services", "settings", "stores"]);
    for (const a of Object.values(THIN_AREAS)) {
      expect(Array.isArray(a.list)).toBe(true);
      expect(Array.isArray(a.items)).toBe(true);
      expect(Array.isArray(a.warm)).toBe(true);
    }
  });
  it("core keeps the 15 original pages unchanged", () => {
    expect(core.list).toHaveLength(12);
    expect(core.items.map((i) => i.key)).toEqual(["/customers/[id]", "/customers/[id]/statement", "/suppliers/[id]"]);
    expect(core.warm).toHaveLength(14);
  });
  it("the empty areas are ready to fill and contribute nothing yet", () => {
    for (const a of ["reports", "stores", "services", "repairs"]) expect(THIN_AREAS[a]).toEqual({ list: [], items: [], warm: [] });
  });
  it("the settings area registers the two reference conversions", () => {
    expect(shellKeyOf("/settings/invoice")).toBe("/settings/invoice");
    expect(shellKeyOf("/notifications")).toBe("/notifications");
    expect(shellKeyOf("/notifications/6f1c9a")).toBe("/notifications/[id]");
    expect(shellCacheable("/notifications/6f1c9a", "")).toBe(true);
    expect(shellCacheable("/notifications/6f1c9a", "?__rsc")).toBe(false);
    expect(settings.warm).toContain("/notifications/shell");
  });
  it("a page of an area that has not been converted is still network-only", () => {
    for (const p of ["/reports/sales", "/repairs", "/stores", "/flexy", "/settings/users", "/settings"]) expect(shellKeyOf(p)).toBeNull();
  });
  it("no path is registered by two areas, and no item key is used twice", () => {
    const lists = Object.values(THIN_AREAS).flatMap((a) => a.list);
    expect(new Set(lists).size).toBe(lists.length);
    const keys = Object.values(THIN_AREAS).flatMap((a) => a.items.map((i) => i.key));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("every warmed path is a page the service worker caches, and the list is deduplicated", () => {
    for (const p of SHELL_WARM_PATHS) expect(shellKeyOf(p), p).not.toBeNull();
    expect(new Set(SHELL_WARM_PATHS).size).toBe(SHELL_WARM_PATHS.length);
  });
  it("an area can add siblings that must not match its item pattern", () => {
    expect(STATIC_SIBLINGS.has("new")).toBe(true);
    expect(shellKeyOf("/notifications/new")).toBeNull();
  });
});

describe("warming a long list of shells", () => {
  const paths = Array.from({ length: 60 }, (_, i) => `/page-${i}`);
  it("fetches every shell, never more than the concurrency limit at once, and counts the good ones", async () => {
    let active = 0;
    let peak = 0;
    const fetcher = vi.fn(async (path: string) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return { ok: path !== "/page-7", text: async () => '<html data-auth="ok">' } as unknown as Response;
    });
    const ok = await warmShells(fetcher as unknown as typeof fetch, paths);
    expect(fetcher).toHaveBeenCalledTimes(60);
    expect(ok).toBe(59);
    expect(peak).toBe(WARM_CONCURRENCY);
    expect(WARM_CONCURRENCY).toBeLessThanOrEqual(4);
  });
  it("does not stop at a failure", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path === "/page-1") throw new Error("offline");
      return { ok: true, text: async () => '<html data-auth="ok">' } as unknown as Response;
    });
    expect(await warmShells(fetcher as unknown as typeof fetch, paths.slice(0, 5), { concurrency: 1 })).toBe(4);
  });
  it("handles an empty list", async () => {
    expect(await warmShells(vi.fn() as unknown as typeof fetch, [])).toBe(0);
  });
});

describe("shared registries", () => {
  it("online-only controls from every area file are aggregated with unique ids", () => {
    const ids = ONLINE_ONLY_CONTROLS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ONLINE_ONLY_CONTROLS.filter((c) => c.part === "3A" || c.part === "3B")).toHaveLength(15);
  });
  it("every area has its own translation file in en, fr and ar, and they stay in step", () => {
    expect(Object.keys(AREA_RESOURCES).sort()).toEqual(["ar", "en", "fr"]);
    const keys = (l: keyof typeof AREA_RESOURCES) => Object.keys(AREA_RESOURCES[l]).sort();
    expect(keys("fr")).toEqual(keys("en"));
    expect(keys("ar")).toEqual(keys("en"));
    expect(keys("en")).toContain("settings.invoice.sync_label");
  });
});
