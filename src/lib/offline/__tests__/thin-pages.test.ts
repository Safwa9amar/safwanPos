import { describe, expect, it, vi } from "vitest";

import { shellCacheable, shellKeyOf, SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";
import { warmShells } from "@/lib/offline/warm-shells";

describe("shellKeyOf", () => {
  it("caches the list pages under their own path", () => {
    for (const p of ["/pos", "/lock", "/customers", "/debts", "/expenses", "/income", "/inventory", "/inventory/categories", "/packs"]) expect(shellKeyOf(p)).toBe(p);
    expect(shellKeyOf("/customers/")).toBe("/customers");
  });
  it("answers every customer with one shell, and the statement with another", () => {
    expect(shellKeyOf("/customers/6f1c")).toBe("/customers/[id]");
    expect(shellKeyOf("/customers/other-id")).toBe("/customers/[id]");
    expect(shellKeyOf("/customers/6f1c/statement")).toBe("/customers/[id]/statement");
  });
  it("leaves every other page to the network", () => {
    for (const p of ["/inventory/other", "/customers/6f1c/other", "/suppliers/1", "/api/session", "/", "/customers/a/statement/x"]) expect(shellKeyOf(p)).toBeNull();
  });
  it("every page the till warms is one it caches", () => {
    for (const p of SHELL_WARM_PATHS) expect(shellKeyOf(p)).not.toBeNull();
  });
});

describe("shellCacheable", () => {
  it("caches documents of list and item pages, and navigation payloads of list pages only", () => {
    expect(shellCacheable("/customers", "")).toBe(true);
    expect(shellCacheable("/customers", "?__rsc")).toBe(true);
    expect(shellCacheable("/customers/6f1c", "")).toBe(true);
    expect(shellCacheable("/customers/6f1c", "?__rsc")).toBe(false);
    expect(shellCacheable("/customers/6f1c/statement", "?__prefetch")).toBe(false);
    expect(shellCacheable("/inventory", "")).toBe(true);
    expect(shellCacheable("/inventory/other", "")).toBe(false);
  });
});

describe("warmShells", () => {
  it("fetches each shell once and counts the answers, whatever fails", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path === "/debts") throw new Error("offline");
      return { ok: path !== "/income" } as Response;
    });
    const ok = await warmShells(fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(SHELL_WARM_PATHS.length);
    expect(ok).toBe(SHELL_WARM_PATHS.length - 2);
  });
});
