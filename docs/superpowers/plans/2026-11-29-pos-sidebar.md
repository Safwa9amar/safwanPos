# Blink POS Sidebar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat POS sidebar with the approved Blink-style sidebar. It has 6 areas that expand like an accordion, live counters, a store card, a ⌘K page finder, a user/lock footer, and an 84px collapsed rail with flyouts.

**Architecture:** blink-server gets one `GET /pos/nav` endpoint that returns the store's open state and the five counters in one round trip. The POS gets a pure nav model (`src/lib/nav-model.ts`: areas, pages, roles, active-route resolution), a polled `useNavStatus` hook, and focused shell components rendered inside the existing shadcn `Sidebar` (`collapsible="icon"`, widths overridden to 264px and 84px).

**Tech Stack:** Hono + zod-openapi + supabase-js (server); Next.js 15, shadcn/ui (Sidebar, Popover, DropdownMenu, Command), lucide-react, i18next, vitest (POS).

Spec: `docs/superpowers/specs/2026-11-29-pos-sidebar-design.md`. Visual: `.superpowers/brainstorm/*/content/sidebar-full.html`.

Small decisions taken while planning (consistent with the spec):
- `/home` (dashboard) becomes the second page of **Sell**, because it is still the landing page for cashiers.
- Store-area pages follow the existing middleware gates. Store settings, Strategy and Staff are owner/manager. Settings and Invoice are `/settings*`, which is also open to repair staff.
- Low stock counts `stockLevel(...) === "low"` from `lib/pos-catalog.ts`, the same rule as `/pos/catalog/products/low-stock`.

---

## File map

**blink-server**
- Create `src/lib/pos-nav.ts`: pure helpers (open order statuses, pending check, low-stock count, per-role counter visibility).
- Create `src/lib/pos-nav.test.ts`.
- Create `src/validators/pos-nav.ts`: the `PosNavResponse` schema.
- Create `src/routes/pos/nav.ts`: `GET /nav`.
- Modify `src/routes/pos/index.ts`: mount `nav`.
- Modify `src/routes/pos/orders/index.ts`: import `OPEN_ORDER_STATUSES` instead of a local `OPEN`.

**safwanPos**
- Create `src/lib/nav-model.ts`: area and page model, `navForRole`, `activeLocation`, `formatCount`.
- Create `src/lib/__tests__/nav-model.test.ts`.
- Create `src/app/nav-actions.ts`: server action `getNavStatus()`.
- Create `src/lib/blink/types/nav.ts`: `NavStatus` type.
- Create `src/components/shell/use-nav-status.ts`: polled hook.
- Create `src/components/shell/counter-pill.tsx`
- Create `src/components/shell/sidebar-store-card.tsx`
- Create `src/components/shell/sidebar-area.tsx`: expanded accordion area.
- Create `src/components/shell/sidebar-rail-area.tsx`: collapsed tile with a popover flyout.
- Create `src/components/shell/sidebar-footer.tsx`
- Create `src/components/shell/nav-search.tsx`: the ⌘K `CommandDialog`.
- Create `src/components/shell/app-sidebar.tsx`: composition.
- Modify `src/components/main-layout.tsx`: use `AppSidebar` and slim the header.
- Modify `src/components/store/notifications-bell.tsx` and `src/components/store/required-actions-indicator.tsx`: add a `variant="sidebar"` labelled trigger.
- Modify `src/locales/{en,fr,ar}/sidebar.json`: new keys.

---

### Task 1: Server nav helpers (TDD)

**Files:** Create `~/blink-server/src/lib/pos-nav.ts` and `~/blink-server/src/lib/pos-nav.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/pos-nav.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countLowStock, isPendingMerchantOrder, navCountVisibility, OPEN_ORDER_STATUSES } from "./pos-nav";

describe("pos-nav", () => {
  it("counts only products at or below their own min_stock (not out, not untracked)", () => {
    assert.equal(
      countLowStock([
        { stock: 3, min_stock: 5 }, // low
        { stock: 5, min_stock: 5 }, // low (at the level)
        { stock: 0, min_stock: 5 }, // out, not low
        { stock: 2, min_stock: 0 }, // no level set
        { stock: "1.5", min_stock: "2" }, // numeric strings from PostgREST
        { stock: 9, min_stock: 5 }, // ok
      ]),
      3
    );
  });
  it("treats a missing or pending merchant status as waiting for the merchant", () => {
    assert.equal(isPendingMerchantOrder(null), true);
    assert.equal(isPendingMerchantOrder("pending"), true);
    assert.equal(isPendingMerchantOrder("accepted"), false);
  });
  it("hides packs from cashier/repair and repairs from cashier", () => {
    assert.deepEqual(navCountVisibility(null), { packs: true, repairs: true });
    assert.deepEqual(navCountVisibility("manager"), { packs: true, repairs: true });
    assert.deepEqual(navCountVisibility("repair"), { packs: false, repairs: true });
    assert.deepEqual(navCountVisibility("cashier"), { packs: false, repairs: false });
  });
  it("lists the open order statuses", () => {
    assert.ok(OPEN_ORDER_STATUSES.includes("processing"));
    assert.ok(!OPEN_ORDER_STATUSES.includes("delivered" as never));
  });
});
```

- [ ] **Step 2: Run** `cd ~/blink-server && npx tsx --test src/lib/pos-nav.test.ts`. Expected: FAIL (cannot find module `./pos-nav`).

- [ ] **Step 3: Implement**

```ts
// src/lib/pos-nav.ts
// Pure rules behind GET /pos/nav (the POS sidebar counters).
import { isLowStock } from "./pos-catalog";

/** Orders still in flight; the same set as GET /pos/orders/count. */
export const OPEN_ORDER_STATUSES = ["processing", "searching", "heading_to_store", "preparation", "pickup", "on_the_way"] as const;

/** An open order the merchant hasn't accepted or rejected yet. */
export const isPendingMerchantOrder = (merchantStatus: string | null | undefined) =>
  !merchantStatus || merchantStatus === "pending";

/** Products "running low": the same rule as /pos/catalog/products/low-stock. */
export function countLowStock(rows: { stock: unknown; min_stock: unknown }[]): number {
  return rows.filter((r) => isLowStock(Number(r.stock ?? 0), Number(r.min_stock ?? 0))).length;
}

/** Which counters a till role may see (null = the owner). */
export function navCountVisibility(role: "manager" | "cashier" | "repair" | null) {
  return { packs: role === null || role === "manager", repairs: role !== "cashier" };
}
```

- [ ] **Step 4: Run** the same command. Expected: PASS (4 tests).

---

### Task 2: `GET /pos/nav`

**Files:** Create `src/validators/pos-nav.ts` and `src/routes/pos/nav.ts`. Modify `src/routes/pos/index.ts` and `src/routes/pos/orders/index.ts`.

- [ ] **Step 1: Validator**

```ts
// src/validators/pos-nav.ts
import { z } from "../openapi";

const count = z.number().int().nonnegative();
export const PosNavResponse = z
  .object({
    store: z.object({ open: z.boolean(), next_open_at: z.string().nullable(), city: z.string().nullable() }),
    counts: z.object({
      orders_pending: count,
      low_stock: count,
      packs_in_review: count.nullable(),
      customers_owing: count,
      repairs_ready: count.nullable(),
    }),
  })
  .openapi("PosNavResponse");
```

- [ ] **Step 2: Route**

```ts
// src/routes/pos/nav.ts
// GET /pos/nav: everything the POS sidebar shows live, in one round trip.
import { countLowStock, isPendingMerchantOrder, navCountVisibility, OPEN_ORDER_STATUSES } from "../../lib/pos-nav";
import { storeOpenState } from "../../lib/store-categories";
import { supabaseAdmin } from "../../lib/supabase";
import { getPos } from "../../middleware/pos-auth";
import { bearer, createRoute, errorResponses, json, router } from "../../openapi";
import { PosNavResponse } from "../../validators/pos-nav";

const app = router();

const route = createRoute({
  method: "get",
  path: "/nav",
  operationId: "posNav",
  tags: ["pos"],
  security: bearer,
  responses: { 200: json(PosNavResponse), 401: errorResponses[401] },
});

const headCount = (r: { count: number | null }) => r.count ?? 0;

app.openapi(route, async (c) => {
  const { storeId, staff } = getPos(c);
  const show = navCountVisibility(staff?.role ?? null);
  const [store, orders, products, packs, customers, repairs] = await Promise.all([
    supabaseAdmin.from("stores").select("hours, is_open, manual_override, city, wilaya").eq("id", storeId).maybeSingle(),
    supabaseAdmin
      .from("orders")
      .select("merchant_status")
      .eq("store_id", storeId)
      .in("status", [...OPEN_ORDER_STATUSES])
      .or("merchant_status.is.null,merchant_status.neq.rejected"),
    supabaseAdmin.from("store_products").select("stock, min_stock").eq("store_id", storeId).range(0, 9999),
    show.packs
      ? supabaseAdmin.from("store_packs").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "under_review")
      : Promise.resolve(null),
    supabaseAdmin.from("pos_customers").select("id", { count: "exact", head: true }).eq("store_id", storeId).gt("balance", 0),
    show.repairs
      ? supabaseAdmin.from("pos_repair_jobs").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "READY")
      : Promise.resolve(null),
  ]);

  const row = (store.data ?? {}) as Record<string, any>;
  const open = store.data ? storeOpenState(row as any) : { is_open: false, next_open_at: null };
  return c.json(
    {
      store: { open: !!open.is_open, next_open_at: open.next_open_at ?? null, city: row.city ?? row.wilaya ?? null },
      counts: {
        orders_pending: (orders.data ?? []).filter((o: any) => isPendingMerchantOrder(o.merchant_status)).length,
        low_stock: countLowStock((products.data ?? []) as any[]),
        packs_in_review: packs ? headCount(packs) : null,
        customers_owing: headCount(customers),
        repairs_ready: repairs ? headCount(repairs) : null,
      },
    },
    200
  );
});

export default app;
```

- [ ] **Step 3: Mount** in `src/routes/pos/index.ts`: add `import nav from "./nav";` next to `import me from "./auth/me";` and `app.route("/", nav);` right after `app.route("/", me);`.
- [ ] **Step 4: Reuse the constant** in `src/routes/pos/orders/index.ts`. Replace the local `const OPEN = [...]` with `import { OPEN_ORDER_STATUSES } from "../../../lib/pos-nav";` and use `[...OPEN_ORDER_STATUSES]` where `OPEN` was used.
- [ ] **Step 5: Verify** `npm run typecheck && npm test`. Expected: 0 errors, all tests pass.
- [ ] **Step 6: Commit** `git add -A src && git commit -m "feat(pos): GET /pos/nav — sidebar counters + open state in one call"`.

---

### Task 3: POS nav model (TDD)

**Files:** Create `src/lib/nav-model.ts` and `src/lib/__tests__/nav-model.test.ts`.

- [ ] **Step 1: Failing test**

```ts
// src/lib/__tests__/nav-model.test.ts
import { describe, expect, it } from "vitest";
import { activeLocation, formatCount, navForRole } from "@/lib/nav-model";

const ids = (role: Parameters<typeof navForRole>[0]) => navForRole(role).map((a) => a.id);
const hrefs = (role: Parameters<typeof navForRole>[0], area: string) =>
  navForRole(role).find((a) => a.id === area)?.pages.map((p) => p.href) ?? [];

describe("navForRole", () => {
  it("gives the owner all six areas", () => {
    expect(ids("owner")).toEqual(["sell", "catalog", "customers", "repairs", "money", "store"]);
  });
  it("hides owner-only pages and empty areas from a cashier", () => {
    expect(ids("cashier")).toEqual(["sell", "catalog", "customers"]);
    expect(hrefs("cashier", "catalog")).not.toContain("/packs");
    expect(hrefs("cashier", "sell")).not.toContain("/reports/history");
  });
  it("gives repair staff repairs, money and the settings pages but not store settings", () => {
    expect(ids("repair")).toContain("repairs");
    expect(hrefs("repair", "store")).toEqual(["/settings", "/settings/invoice"]);
  });
});

describe("activeLocation", () => {
  const areas = navForRole("owner");
  it.each([
    ["/pos", "sell", "/pos"],
    ["/orders/123", "sell", "/orders"],
    ["/purchases", "catalog", "/suppliers"],
    ["/suppliers/new-purchase-order", "catalog", "/suppliers"],
    ["/repairs/stats", "repairs", "/repairs/stats"],
    ["/repairs/42", "repairs", "/repairs"],
    ["/reports/ai-history", "money", "/reports"],
    ["/reports/history", "sell", "/reports/history"],
    ["/settings/users", "store", "/settings/users"],
    ["/settings", "store", "/settings"],
  ])("%s → %s %s", (path, area, href) => {
    expect(activeLocation(areas, path)).toEqual({ areaId: area, href });
  });
  it("returns nulls for an unknown path", () => {
    expect(activeLocation(areas, "/nowhere")).toEqual({ areaId: null, href: null });
  });
});

describe("formatCount", () => {
  it("hides zero/null and caps at 99+", () => {
    expect(formatCount(0)).toBeNull();
    expect(formatCount(null)).toBeNull();
    expect(formatCount(7)).toBe("7");
    expect(formatCount(150)).toBe("99+");
  });
});
```

- [ ] **Step 2: Run** `cd ~/safwanPos && npx vitest run src/lib/__tests__/nav-model.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

```ts
// src/lib/nav-model.ts
// The POS sidebar's information architecture: 6 areas, their pages, the till
// roles that may open each page (mirrors src/middleware.ts) and the live
// counter each one shows. Pure, so it is unit-tested.
import {
  BarChart3, Bot, Boxes, FileText, History, LayoutGrid, Library, Lightbulb, Package, PackageCheck,
  ReceiptText, ScanLine, Settings, ShoppingBag, ShoppingCart, Store, Truck, UserCog, Users, Wallet,
  Wrench, HandCoins, Banknote, Landmark, ChartColumn, type LucideIcon,
} from "lucide-react";
import type { PosRole } from "@/lib/blink/types/core";

export type NavCounterKey = "orders_pending" | "low_stock" | "packs_in_review" | "customers_owing" | "repairs_ready";
export type CounterTone = "red" | "amber" | "grey";
export interface NavCounter { key: NavCounterKey; tone: CounterTone; }

export interface NavPage {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  roles: PosRole[];
  /** Only this exact path (plus `also`) lights the page. */
  exact?: boolean;
  /** Other path prefixes that belong to this page. */
  also?: string[];
  counter?: NavCounter;
}
export interface NavArea {
  id: "sell" | "catalog" | "customers" | "repairs" | "money" | "store";
  labelKey: string;
  icon: LucideIcon;
  pages: NavPage[];
  counter?: NavCounter;
}

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
const ADMIN: PosRole[] = ["owner", "manager"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];

export const NAV_AREAS: NavArea[] = [
  {
    id: "sell", labelKey: "sidebar.area.sell", icon: ShoppingBag, counter: { key: "orders_pending", tone: "red" },
    pages: [
      { href: "/pos", labelKey: "sidebar.pos_screen", icon: ShoppingCart, roles: ALL, exact: true },
      { href: "/home", labelKey: "sidebar.dashboard", icon: LayoutGrid, roles: ALL, exact: true },
      { href: "/orders", labelKey: "sidebar.orders", icon: PackageCheck, roles: ALL, counter: { key: "orders_pending", tone: "red" } },
      { href: "/reports/history", labelKey: "sidebar.sales_history", icon: History, roles: ADMIN_REPAIR },
    ],
  },
  {
    id: "catalog", labelKey: "sidebar.area.catalog", icon: Package, counter: { key: "low_stock", tone: "amber" },
    pages: [
      { href: "/inventory", labelKey: "sidebar.products", icon: Package, roles: ALL, counter: { key: "low_stock", tone: "amber" } },
      { href: "/packs", labelKey: "sidebar.packs", icon: Boxes, roles: ADMIN, counter: { key: "packs_in_review", tone: "grey" } },
      { href: "/product-discovery", labelKey: "sidebar.library", icon: Library, roles: ALL },
      { href: "/suppliers", labelKey: "sidebar.suppliers_purchases", icon: Truck, roles: ALL, also: ["/purchases"] },
    ],
  },
  {
    id: "customers", labelKey: "sidebar.area.customers", icon: Users, counter: { key: "customers_owing", tone: "grey" },
    pages: [
      { href: "/customers", labelKey: "sidebar.customers_management", icon: Users, roles: ALL },
      { href: "/debts", labelKey: "sidebar.debts", icon: HandCoins, roles: ALL, counter: { key: "customers_owing", tone: "grey" } },
    ],
  },
  {
    id: "repairs", labelKey: "sidebar.area.repairs", icon: Wrench, counter: { key: "repairs_ready", tone: "grey" },
    pages: [
      { href: "/repairs", labelKey: "sidebar.repairs", icon: Wrench, roles: ADMIN_REPAIR, counter: { key: "repairs_ready", tone: "grey" } },
      { href: "/repairs/purchases", labelKey: "sidebar.repair_purchases", icon: ScanLine, roles: ADMIN_REPAIR },
      { href: "/repairs/stats", labelKey: "sidebar.repair_stats", icon: ChartColumn, roles: ADMIN_REPAIR },
    ],
  },
  {
    id: "money", labelKey: "sidebar.area.money", icon: Wallet,
    pages: [
      { href: "/stats", labelKey: "sidebar.stats", icon: BarChart3, roles: ADMIN_REPAIR },
      { href: "/income", labelKey: "sidebar.income", icon: Banknote, roles: ADMIN_REPAIR },
      { href: "/expenses", labelKey: "sidebar.expenses", icon: Landmark, roles: ADMIN_REPAIR },
      { href: "/reports", labelKey: "sidebar.ai_reports", icon: Bot, roles: ADMIN_REPAIR, exact: true, also: ["/reports/ai-history"] },
    ],
  },
  {
    id: "store", labelKey: "sidebar.area.store", icon: Store,
    pages: [
      { href: "/store", labelKey: "sidebar.store_settings", icon: Store, roles: ADMIN },
      { href: "/strategy", labelKey: "sidebar.strategy", icon: Lightbulb, roles: ADMIN },
      { href: "/settings/users", labelKey: "sidebar.staff", icon: UserCog, roles: ADMIN },
      { href: "/settings/invoice", labelKey: "sidebar.invoice", icon: ReceiptText, roles: ADMIN_REPAIR },
      { href: "/settings", labelKey: "sidebar.settings", icon: Settings, roles: ADMIN_REPAIR, exact: true, also: ["/settings/profile"] },
    ],
  },
];

/** The areas and pages a till role may open (areas with no page are dropped). */
export function navForRole(role: PosRole | undefined | null): NavArea[] {
  if (!role) return [];
  return NAV_AREAS.map((a) => ({ ...a, pages: a.pages.filter((p) => p.roles.includes(role)) })).filter((a) => a.pages.length > 0);
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** How long a match `page` gives `path` (0 = no match); the longest match wins. */
function matchLength(page: NavPage, path: string): number {
  const prefixes = page.exact ? [] : [page.href];
  let best = path === page.href ? page.href.length : 0;
  for (const p of [...prefixes, ...(page.also ?? [])]) if (under(path, p)) best = Math.max(best, p.length);
  return best;
}

/** The area and page the current route belongs to. */
export function activeLocation(areas: NavArea[], pathname: string): { areaId: NavArea["id"] | null; href: string | null } {
  let hit: { areaId: NavArea["id"]; href: string; len: number } | null = null;
  for (const a of areas)
    for (const p of a.pages) {
      const len = matchLength(p, pathname);
      if (len > 0 && (!hit || len > hit.len)) hit = { areaId: a.id, href: p.href, len };
    }
  return hit ? { areaId: hit.areaId, href: hit.href } : { areaId: null, href: null };
}

/** Counter text: hidden at 0/unknown, "99+" above 99. */
export function formatCount(n: number | null | undefined): string | null {
  if (!n || n <= 0) return null;
  return n > 99 ? "99+" : String(n);
}
```

- [ ] **Step 4: Run** the test again. Expected: PASS. If `FileText` is reported as unused by lint, drop it from the import.
- [ ] **Step 5: Commit** `git add src/lib/nav-model.ts src/lib/__tests__/nav-model.test.ts && git commit -m "feat(nav): sidebar model — 6 areas, role filter, active route"`.

---

### Task 4: Live status (action + hook)

**Files:** Create `src/lib/blink/types/nav.ts`, `src/app/nav-actions.ts` and `src/components/shell/use-nav-status.ts`.

```ts
// src/lib/blink/types/nav.ts
import type { NavCounterKey } from "@/lib/nav-model";
export interface NavStatus {
  store: { open: boolean; next_open_at: string | null; city: string | null };
  counts: Record<NavCounterKey, number | null>;
}
```

```ts
// src/app/nav-actions.ts
"use server";
import { blinkFetch } from "@/lib/blink/client";
import type { NavStatus } from "@/lib/blink/types/nav";

/** GET /pos/nav, or null when it fails (the sidebar then just hides its counters). */
export async function getNavStatus(): Promise<NavStatus | null> {
  try {
    return await blinkFetch<NavStatus>("/pos/nav");
  } catch {
    return null;
  }
}
```

```ts
// src/components/shell/use-nav-status.ts
"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { getNavStatus } from "@/app/nav-actions";
import { usePolled } from "@/components/store/use-polled";

/** Sidebar counters + store open state: every 60 s (paused while hidden) and on each navigation. */
export function useNavStatus() {
  const pathname = usePathname();
  const polled = usePolled(getNavStatus);
  const { refresh } = polled;
  useEffect(() => {
    void refresh();
  }, [pathname, refresh]);
  return polled.data;
}
```

Before writing the hook, check that `usePolled` returns `refresh` (it's used as `{ data, loaded, refresh, setData }` in `notifications-bell.tsx`), and that `blinkFetch` redirects on 401/423 by throwing a Next redirect. That throw must propagate, so re-throw when the error isn't a `BlinkApiError`: `catch (e) { if (!(e instanceof BlinkApiError)) throw e; return null; }`, importing `BlinkApiError` from `@/lib/blink/client`.

- [ ] Write the three files, using the `BlinkApiError` re-throw version of `getNavStatus`.
- [ ] Run `npx tsc --noEmit`. Expected: clean.
- [ ] Commit `feat(nav): live sidebar status via GET /pos/nav`.

---

### Task 5: Labelled footer triggers for Alerts / To do

**Files:** Modify `src/components/store/notifications-bell.tsx` and `src/components/store/required-actions-indicator.tsx`.

- [ ] In both components, add `variant?: "icon" | "sidebar"` to the exported component's props, defaulting to `"icon"`, and pass it down. When `variant === "sidebar"`, replace the trigger `<Button variant="ghost" size="icon">…</Button>` with:

```tsx
<button
  type="button"
  onClick={() => setOpen(true)}
  className="relative flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-card px-2 py-2 text-xs font-semibold text-foreground/80 hover:bg-muted"
>
  <Bell className="h-4 w-4" />            {/* ListChecks in required-actions-indicator */}
  {label}                                  {/* t("sidebar.alerts") / t("sidebar.todo") */}
  {count > 0 && (
    <span className="absolute -end-1.5 -top-1.5 rounded-full border-2 border-card bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">
      {badgeLabel(count)}
    </span>
  )}
</button>
```

The count is the unread count for the bell, and `total` with the `bg-destructive` or `bg-warning` color rule for To do. Keep the Sheet untouched.

- [ ] `npx tsc --noEmit`, commit `feat(store): sidebar variant for alerts and to-do triggers`.

---

### Task 6: Sidebar components

**Files:** Create in `src/components/shell/`: `counter-pill.tsx`, `sidebar-store-card.tsx`, `sidebar-area.tsx`, `sidebar-rail-area.tsx`, `nav-search.tsx`, `sidebar-footer.tsx` and `app-sidebar.tsx`.

The full code follows the visual reference. Key rules:
- **CounterPill**: `({ value, tone }: { value: number | null | undefined; tone: CounterTone })`. It renders `formatCount(value)` in a pill:
  - red: `bg-primary text-primary-foreground`
  - amber: `bg-warning/20 text-warning-foreground dark:text-warning`
  - grey: `bg-muted text-muted-foreground`
  - It renders nothing when the value is null.
- **SidebarStoreCard** (`{ user, status, collapsed }`):
  - Expanded: a pink-tint gradient card (`bg-gradient-to-br from-accent to-[hsl(var(--primary)/0.08)] border border-primary/20 rounded-2xl p-2.5`) with `StoreAvatar` (40px) and name. A dot shows `bg-success` with a soft ring when `status.store.open`, `bg-muted-foreground/40` otherwise, followed by the open/closed label and city. A `ChevronsUpDown` appears when switching is possible. It is the same dropdown as `StoreSwitcher` (owner with more than one store, calling `switchStore`); otherwise it is a `Link` to `/store` for owner/manager and plain for others.
  - Collapsed: only the 44px logo with a `ring-2 ring-primary/30`.
- **SidebarArea** (`{ area, activeHref, open, onToggle, counts }`): a row button with a 32px tile.
  - Tile colors: active area `bg-primary text-primary-foreground shadow-[0_6px_14px_hsl(var(--primary)/0.35)]`, else `bg-muted text-muted-foreground`.
  - The row has a label, `CounterPill`, and a chevron rotated when open.
  - Open: a list `ms-[26px] border-s-2 border-primary/15` of `Link`s with `rounded-full px-2.5 py-2 text-[13.5px]`. The active link gets `bg-accent text-primary font-bold`, others `text-muted-foreground hover:bg-muted`. Each has a 16px icon and a page `CounterPill`.
  - Uses `Collapsible` from `@/components/ui/collapsible`.
- **SidebarRailArea** (`{ area, activeHref, counts }`): a `Popover` with `side="right"` (`"left"` in RTL via `useLanguage().dir`). The trigger is a 64px-wide button with a 36px tile, a short label (`text-[10.5px]`) and a top-end red dot counter. The content is a 200px card titled with the area name and listing the page links. It closes on link click (controlled `open` state).
- **NavSearch** (`{ areas }`): `CommandDialog` from `@/components/ui/command`, opened by a "Find a page… ⌘K" pill button or by `keydown` (`(e.metaKey || e.ctrlKey) && e.key === "k"`). It shows a group per area with its pages and calls `router.push(href)` on select.
- **SidebarFooter** (`{ user, collapsed }`):
  - Expanded: a row with `<NotificationsBell variant="sidebar" />`, `<RequiredActionsIndicator variant="sidebar" />` and `<LanguageSwitcher />`. Below it, a user card that is the `UserMenu` dropdown trigger: avatar (`user.avatar`, initials fallback), name, and a role chip `rounded-full bg-accent text-primary text-[11px] font-bold` with label `t(\`sidebar.role.${user.posRole}\`)`. Next to it, a dark lock button `bg-foreground text-background rounded-xl size-9` that calls `lockTill()`.
  - Collapsed: the bell (icon variant) and the avatar only.
  - `UserMenu` gains an optional `trigger?: React.ReactNode` prop, and the default trigger is unchanged.
- **AppSidebar**: `<Sidebar collapsible="icon">` with `useSidebar()`. `collapsed = state === "collapsed" && !isMobile`. Compose: brand row (wordmark, or the `logo-b` mark when collapsed, plus a toggle `PanelLeftClose`/`PanelLeftOpen` button calling `toggleSidebar`), store card, NavSearch (expanded only), areas (`SidebarArea` list or `SidebarRailArea` list), footer. The open set of areas starts as `{activeArea}` and adds the active area on navigation.
- **Widths**: in `main-layout.tsx`, set `<SidebarProvider style={{ "--sidebar-width": "16.5rem", "--sidebar-width-icon": "5.25rem" } as React.CSSProperties}>`.

- [ ] Write each file, starting with `counter-pill.tsx` and ending with `app-sidebar.tsx`. Run `npx tsc --noEmit` after each.
- [ ] Commit `feat(shell): Blink-style sidebar — areas, counters, store card, finder, rail`.

### Task 7: Wire into the layout + i18n

- [ ] **`main-layout.tsx`**: replace the `Sidebar…` block with `<AppSidebar />` and delete the `NAV` constant and the unused imports. The header keeps `SidebarTrigger` (mobile only: `className="md:hidden"`), `Breadcrumbs`, `OrdersHeaderLink`, `ThemeToggle` and `LockButton`. Remove `StoreSwitcher`, `RequiredActionsIndicator`, `NotificationsBell`, `LanguageSwitcher` and `UserMenu` from the header, since they now live in the sidebar.
- [ ] **`sidebar.json`** (en/fr/ar): add the keys below, reusing existing ones where they already exist (`sidebar.pos_screen`, `sidebar.orders`, `sidebar.dashboard`, `sidebar.sales_history`, `sidebar.packs`, `sidebar.customers_management`, `sidebar.debts`, `sidebar.repairs`, `sidebar.repair_purchases`, `sidebar.repair_stats`, `sidebar.stats`, `sidebar.income`, `sidebar.expenses`, `sidebar.store_settings`, `sidebar.strategy`):

| key | en | fr | ar |
|---|---|---|---|
| sidebar.area.sell | Sell | Vendre | البيع |
| sidebar.area.catalog | Catalog | Catalogue | الكتالوج |
| sidebar.area.customers | Customers | Clients | الزبائن |
| sidebar.area.repairs | Repairs | Réparations | التصليحات |
| sidebar.area.money | Money | Finances | المالية |
| sidebar.area.store | Store | Boutique | المتجر |
| sidebar.products | Products | Produits | المنتجات |
| sidebar.library | Blink library | Bibliothèque Blink | مكتبة Blink |
| sidebar.suppliers_purchases | Suppliers & purchases | Fournisseurs & achats | الموردون والمشتريات |
| sidebar.ai_reports | AI reports | Rapports IA | تقارير الذكاء الاصطناعي |
| sidebar.staff | Staff | Équipe | الموظفون |
| sidebar.invoice | Invoice | Facture | الفاتورة |
| sidebar.settings | Settings | Paramètres | الإعدادات |
| sidebar.find_page | Find a page… | Trouver une page… | ابحث عن صفحة… |
| sidebar.find_empty | No page found | Aucune page trouvée | لا توجد صفحة |
| sidebar.alerts | Alerts | Alertes | التنبيهات |
| sidebar.todo | To do | À faire | للقيام |
| sidebar.open_now | Open | Ouvert | مفتوح |
| sidebar.closed_now | Closed | Fermé | مغلق |
| sidebar.collapse | Collapse sidebar | Réduire le menu | طي القائمة |
| sidebar.expand | Expand sidebar | Agrandir le menu | توسيع القائمة |
| sidebar.role.owner | Owner | Propriétaire | المالك |
| sidebar.role.manager | Manager | Gérant | المدير |
| sidebar.role.cashier | Cashier | Caissier | أمين الصندوق |
| sidebar.role.repair | Repair | Réparateur | فني التصليح |

- [ ] Run `npx tsc --noEmit && npx vitest run && npm run lint` (0 errors) and `BLINK_API_URL=http://localhost:3001 NEXT_PUBLIC_SITE_URL=http://localhost:3100 npx next build`. Expected: success.
- [ ] Commit `feat(shell): new sidebar in the layout, header slimmed, en/fr/ar`.

### Task 8: Ship

- [ ] blink-server: `npm run typecheck && npm test`, bump the version (`chore(release)`), push `main`, then wait for `/health` to show the new version on both Render services and check that `GET /pos/nav` with a junk token returns `401 token_expired`.
- [ ] POS: deploy to Vercel `blink-pos` from a clean detached worktree of the commit (`vercel deploy --prod`), then smoke `/login` 200 and `/pos` 307 → `/login`.
- [ ] Note that the pack migration `20261129130000_pos_sale_packs.sql` must be applied before this server deploy, because v1.0.45 is already in `main` locally. Order: the user applies it, then push.
