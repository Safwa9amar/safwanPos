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
    for (const p of ["/inventory/other", "/customers/6f1c/other", "/api/session", "/", "/customers/a/statement/x"]) expect(shellKeyOf(p)).toBeNull();
  });
  it("every page the till warms is one it caches", () => {
    for (const p of SHELL_WARM_PATHS) expect(shellKeyOf(p)).not.toBeNull();
  });
});

describe("shellKeyOf — suppliers and purchases", () => {
  it("caches the list pages, one shell for every supplier, and the new-order page under its own key", () => {
    expect(shellKeyOf("/suppliers")).toBe("/suppliers");
    expect(shellKeyOf("/purchases")).toBe("/purchases");
    expect(shellKeyOf("/suppliers/6f1c")).toBe("/suppliers/[id]");
    expect(shellKeyOf("/suppliers/new-purchase-order")).toBe("/suppliers/new-purchase-order");
    expect(shellKeyOf("/suppliers/new-purchase-order")).not.toBe("/suppliers/[id]");
    expect(shellCacheable("/suppliers/6f1c", "?__rsc")).toBe(false);
  });
});

describe("shellKeyOf — static siblings of an item page", () => {
  it("never treats a known static page as an item", () => {
    for (const p of ["/customers/new", "/customers/import", "/customers/new-purchase-order"]) expect(shellKeyOf(p)).toBeNull();
  });
  it("still answers an id that merely looks similar", () => {
    expect(shellKeyOf("/customers/new-customer-id")).toBe("/customers/[id]");
  });
});

describe("shellCacheable", () => {
  it("caches the documents of thin pages and never a navigation payload", () => {
    expect(shellCacheable("/customers", "")).toBe(true);
    expect(shellCacheable("/customers", "?__rsc")).toBe(false);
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
      const body = path === "/pos" ? '<html data-auth="unreachable">' : '<html data-auth="ok">';
      return { ok: path !== "/income", text: async () => body } as unknown as Response;
    });
    const ok = await warmShells(fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(SHELL_WARM_PATHS.length);
    // not counted: the one that failed, the one that answered an error, and the one rendered without a user
    expect(ok).toBe(SHELL_WARM_PATHS.length - 3);
  });
});
