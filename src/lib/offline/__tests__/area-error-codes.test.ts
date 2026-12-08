import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * When Blink is unreachable but the PC has internet, every read of the stores / services / repairs areas must answer `code: "network"`
 * (so `ensureOk` falls back to the saved copy and the repairs writes are queued) and a refusal must keep the API's own code.
 */
const session = { userId: "u1", role: "ADMIN", posRole: "owner", tenantId: "t1", staff: null, name: "Owner" };
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/blink/client", async (orig) => ({ ...(await orig<typeof import("@/lib/blink/client")>()), blinkFetch: vi.fn() }));
vi.mock("@/lib/blink/session", () => {
  class AuthError extends Error {
    constructor(message: string, readonly status = 401) {
      super(message);
    }
  }
  return {
    AuthError,
    getSession: async () => session,
    getPosSession: async () => session,
    requireSession: async () => session,
    requireTenantId: async () => "t1",
    requirePosRole: async () => session,
    requirePermission: async () => session,
    sessionMay: async () => true,
    requireRole: async () => session,
  };
});

import { getEarnings } from "@/app/earnings/actions";
import { getDues } from "@/app/blink-cash/actions";
import { getFlexyBalance } from "@/app/flexy/actions";
import { getWalletOverview } from "@/app/flexy/wallet/actions";
import { getOrders } from "@/app/orders/actions";
import { listPricingProducts } from "@/app/pricing/actions";
import { searchLibrary } from "@/app/product-discovery/actions";
import { getRepairJobs, setRepairStatus } from "@/app/repairs/actions";
import { getPartPurchases } from "@/app/repairs/purchases/actions";
import { getRepairStats } from "@/app/repairs/stats/actions";
import { getStore } from "@/app/store/actions";
import { getCustomers as getStoreCustomers } from "@/app/store/customers/actions";
import { getDrivers as getStoreRiders } from "@/app/store/riders/actions";
import { getOwnedStore, getStoresPageData } from "@/app/stores/actions";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";

const fetchMock = vi.mocked(blinkFetch);
/** Blink fails on every call (the rejection is made when the action calls, not when it is set up). */
const failWith = (make: () => BlinkApiError) => fetchMock.mockImplementation(() => Promise.reject(make()));
const unreachable = () => new BlinkApiError(0, undefined, "fetch failed");
const gateway = () => new BlinkApiError(503, undefined, "Service unavailable");
const refused = () => new BlinkApiError(422, "repair_credit_exceeded", "The bill is higher.");

const AREAS: Record<string, () => Promise<unknown>> = {
  "stores: list": () => getStoresPageData(),
  "stores: one": () => getOwnedStore("s1"),
  "store: settings": () => getStore(),
  "store: customers": () => getStoreCustomers(""),
  "store: riders": () => getStoreRiders(),
  "orders: list": () => getOrders("active"),
  "pricing: products": () => listPricingProducts(),
  "product-discovery: library": () => searchLibrary("", undefined),
  "blink-cash: dues": () => getDues(),
  "earnings": () => getEarnings({} as never),
  "flexy: balance": () => getFlexyBalance(),
  "flexy: wallet": () => getWalletOverview(),
  "repairs: list": () => getRepairJobs(),
  "repairs: purchases": () => getPartPurchases(),
  "repairs: stats": () => getRepairStats({ from: new Date("2026-12-01"), to: new Date("2026-12-06") }),
};

beforeEach(() => {
  fetchMock.mockReset();
});

describe("server actions report an unreachable Blink as code 'network'", () => {
  for (const [name, run] of Object.entries(AREAS)) {
    it(`${name}: status 0 and a gateway answer`, async () => {
      for (const make of [unreachable, gateway]) {
        failWith(make);
        const res = (await run()) as { code?: string; error?: string };
        expect(res.error, name).toBeTruthy();
        expect(res.code, name).toBe("network");
      }
    });
  }

  it("a refusal keeps the API's own code (not 'network')", async () => {
    for (const [name, run] of Object.entries(AREAS)) {
      failWith(refused);
      expect(((await run()) as { code?: string }).code, name).toBe("repair_credit_exceeded");
    }
  });

  it("a repairs WRITE too: unreachable -> network (queued), refused -> its own code", async () => {
    failWith(unreachable);
    expect(await setRepairStatus("j1", "READY")).toMatchObject({ code: "network" });
    failWith(refused);
    expect(await setRepairStatus("j1", "READY")).toMatchObject({ code: "repair_credit_exceeded" });
  });
});
