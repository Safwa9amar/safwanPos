import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { FEATURES } from "@/lib/features";
import { ONLINE_ONLY_CONTROLS, onlineOnlyFor } from "@/lib/offline/online-only-controls";
import { REPAIR_STATUSES } from "@/lib/repairs";
import { buildRepairsArea, repairs } from "@/lib/offline/thin/repairs";
import { AREA_RESOURCES } from "@/locales/areas";
import { rolesForPath } from "@/lib/offline/roles";
import { SHELL_WARM_PATHS, shellKeyOf, STATIC_SIBLINGS } from "@/lib/offline/thin-pages";
import enRepairs from "@/locales/en/area-repairs.json";
import frRepairs from "@/locales/fr/area-repairs.json";
import arRepairs from "@/locales/ar/area-repairs.json";

describe("repairs thin pages", () => {
  const on = buildRepairsArea(true);
  const keyIn = (path: string): string | null => {
    // the same decision `shellKeyOf` makes, for an area that is switched on
    if (on.list.includes(path)) return path;
    if (new Set(on.siblings ?? []).has(path.split("/")[2] ?? "")) return null;
    return on.items.find((i) => i.test.test(path))?.key ?? null;
  };

  it("registers the five pages: three static ones, the ticket, and its print sub-page", () => {
    expect(on.list).toEqual(["/repairs", "/repairs/purchases", "/repairs/stats"]);
    expect(on.items.map((i) => i.key)).toEqual(["/repairs/[id]", "/repairs/[id]/print"]);
  });
  it("every ticket id (also a temp id) shares one shell, and the print page has its own", () => {
    for (const id of ["6f1c9a2e", "tmp_6f1c9a2e-1111-4222-8333-444455556666", "123"]) {
      expect(keyIn(`/repairs/${id}`)).toBe("/repairs/[id]");
      expect(keyIn(`/repairs/${id}/print`)).toBe("/repairs/[id]/print");
    }
    expect(keyIn("/repairs/6f1c9a2e/print/x")).toBeNull();
  });
  it("the static pages next to the ticket are not mistaken for a ticket", () => {
    expect(keyIn("/repairs/stats")).toBe("/repairs/stats");
    expect(keyIn("/repairs/purchases")).toBe("/repairs/purchases");
    expect(on.siblings).toContain("stats");
    // "purchases" is already a shared sibling name in the aggregator
    expect(STATIC_SIBLINGS.has("purchases")).toBe(true);
  });
  it("warms each shell once, with `shell` standing for any ticket", () => {
    expect(on.warm).toEqual(["/repairs", "/repairs/purchases", "/repairs/stats", "/repairs/shell", "/repairs/shell/print"]);
    for (const p of on.warm) expect(keyIn(p), p).not.toBeNull();
    expect(new Set(on.warm).size).toBe(on.warm.length);
  });
  it("is ready for the roles of the middleware: owner, manager and repair, never cashier", () => {
    for (const p of ["/repairs", "/repairs/abc", "/repairs/abc/print", "/repairs/stats", "/repairs/purchases"]) expect(rolesForPath(p), p).toEqual(["owner", "manager", "repair"]);
  });
});

describe("while the feature flag is off nothing is registered, warmed or cached", () => {
  it("the area is empty and the app's shell list names no repairs path", () => {
    expect(buildRepairsArea(false)).toEqual({ list: [], items: [], warm: [] });
    expect(FEATURES.repairs).toBe(false); // this test describes today's flag; the flag itself is not touched by this area
    expect(repairs).toEqual({ list: [], items: [], warm: [] });
    expect(SHELL_WARM_PATHS.filter((p) => p.startsWith("/repairs"))).toEqual([]);
    for (const p of ["/repairs", "/repairs/abc", "/repairs/stats", "/repairs/abc/print"]) expect(shellKeyOf(p), p).toBeNull();
  });
});

describe("online-only controls of repairs", () => {
  it("registers the receipt scan / photo, the photo view, and the WhatsApp / SMS links with a reason, in files that exist and wrap them", () => {
    const mine = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "repairs");
    expect(mine.map((c) => c.id).sort()).toEqual(["repairs_notify_sms", "repairs_notify_whatsapp", "repairs_receipt_photo_view", "repairs_receipt_scan", "repairs_receipt_scan_button"]);
    expect(mine.find((c) => c.id === "repairs_receipt_scan")!.reason).toBe("ai");
    for (const c of mine) {
      const src = readFileSync(resolve(process.cwd(), c.component), "utf8");
      expect(src, c.id).toContain("<OnlineOnly");
      expect(onlineOnlyFor(c.component).length).toBeGreaterThan(0);
    }
  });
});

describe("translations", () => {
  const keys = (o: Record<string, string>) => Object.keys(o).sort();
  it("en, fr and ar have exactly the same keys, none empty, and the same {{placeholders}}", () => {
    expect(keys(frRepairs)).toEqual(keys(enRepairs));
    expect(keys(arRepairs)).toEqual(keys(enRepairs));
    const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(",");
    for (const k of keys(enRepairs)) {
      for (const lang of [enRepairs, frRepairs, arRepairs] as Record<string, string>[]) expect(lang[k]?.length, k).toBeGreaterThan(2);
      expect(ph((frRepairs as Record<string, string>)[k]), `fr ${k}`).toBe(ph((enRepairs as Record<string, string>)[k]));
      expect(ph((arRepairs as Record<string, string>)[k]), `ar ${k}`).toBe(ph((enRepairs as Record<string, string>)[k]));
    }
  });
  it("is merged into the app's resources", () => {
    expect((AREA_RESOURCES.en as Record<string, string>)["repairs.sync.create"]).toBe(enRepairs["repairs.sync.create"]);
    expect((AREA_RESOURCES.ar as Record<string, string>)["repairs.sync.create"]).toBe(arRepairs["repairs.sync.create"]);
  });
  it("has a sync-centre label for every status a ticket can be set to, every other queued change, and reads as a sentence with the customer's name", () => {
    for (const s of REPAIR_STATUSES) expect(enRepairs, s).toHaveProperty(`repairs.sync.status.${s}`);
    for (const k of ["create", "edit", "note", "notified", "part_add", "part_remove", "deposit", "collect", "warranty", "delete", "purchase", "purchase_delete", "assign"]) expect(enRepairs, k).toHaveProperty(`repairs.sync.${k}`);
    expect(enRepairs["repairs.sync.status.READY"]).toBe("Repair {{ticket}} for {{name}} marked Ready");
  });
  it("every offline-only key the screens use exists (checked against the source)", () => {
    const used = new Set<string>();
    for (const f of ["src/components/repairs/repair-detail-client.tsx", "src/components/repairs/repair-detail-page.tsx", "src/components/repairs/repair-dialogs.tsx", "src/components/repairs/repairs-page-client.tsx", "src/components/repairs/intake-sheet.tsx", "src/components/repairs/repair-stats-client.tsx", "src/components/repairs/purchases/purchases-page-client.tsx", "src/components/repairs/purchases/purchase-sheet.tsx", "src/components/repairs/print/repair-print.tsx", "src/components/repairs/print/repair-print-page.tsx", "src/hooks/use-repair-writes.ts", "src/lib/offline/repairs-calls.ts"]) {
      for (const m of readFileSync(resolve(process.cwd(), f), "utf8").matchAll(/["'`](repairs\.offline\.[A-Za-z.]+)["'`]/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(20);
    for (const k of used) expect(enRepairs, k).toHaveProperty(k);
  });
});
