import { beforeEach, describe, expect, it } from "vitest";

import { applyActingStaff, clearActingStaff, readActing, writeActingOwner, writeActingStaff } from "@/lib/offline/acting-staff";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const owner = { id: "u1", name: "hamza", posRole: "owner", role: "ADMIN", storeId: "store-1", staff: null, ownerName: "hamza" } as never;
const staffOf = (staff: { id: string; name: string; role: "manager" | "cashier" | "repair" }) => ({ kind: "staff" as const, staff });
const amine = { id: "s1", name: "Amine", role: "cashier" as const };

describe("acting staff", () => {
  it("remembers the offline switch for one store only", () => {
    writeActingStaff("store-1", amine);
    expect(readActing("store-1")).toEqual({ kind: "staff", staff: amine });
    expect(readActing("store-2")).toBeNull();
    clearActingStaff();
    expect(readActing("store-1")).toBeNull();
  });
  it("makes the session look like that staff member", () => {
    const u = applyActingStaff(owner, staffOf(amine))!;
    expect(u).toMatchObject({ name: "Amine", posRole: "cashier", role: "CASHIER", staff: amine, ownerName: "hamza", storeId: "store-1" });
    expect(applyActingStaff(owner, staffOf({ ...amine, role: "manager" }))!.role).toBe("ADMIN");
    expect(applyActingStaff(owner, staffOf({ ...amine, role: "repair" }))!.role).toBe("PHONE_REPAIR");
  });
  it("changes nothing without a switch, or when the session already is that staff member", () => {
    expect(applyActingStaff(owner, null)).toBe(owner);
    const asAmine = { ...(owner as object), staff: amine, posRole: "cashier" } as never;
    expect(applyActingStaff(asAmine, staffOf(amine))).toBe(asAmine);
    expect(applyActingStaff(null, staffOf(amine))).toBeNull();
  });

  it("remembers that the owner unlocked offline, for one store only", () => {
    writeActingOwner("store-1");
    expect(readActing("store-1")).toEqual({ kind: "owner" });
    expect(readActing("store-2")).toBeNull();
    writeActingStaff("store-1", amine);
    expect(readActing("store-1")).toEqual({ kind: "staff", staff: amine });
  });
  it("still reads a marker written before the owner could unlock offline (no owner flag)", () => {
    store.set("blink-pos:acting-staff", JSON.stringify({ storeId: "store-1", staff: amine }));
    expect(readActing("store-1")).toEqual({ kind: "staff", staff: amine });
    store.set("blink-pos:acting-staff", "not json");
    expect(readActing("store-1")).toBeNull();
    store.set("blink-pos:acting-staff", JSON.stringify({ storeId: "store-1" }));
    expect(readActing("store-1")).toBeNull();
  });
  it("turns a staff session into the owner view when the owner is acting, with no staff id", () => {
    const asAmine = { ...(owner as object), name: "Amine", staff: amine, posRole: "cashier", role: "CASHIER" } as never;
    const u = applyActingStaff(asAmine, { kind: "owner" })!;
    expect(u).toMatchObject({ name: "hamza", posRole: "owner", role: "ADMIN", staff: null, ownerName: "hamza", storeId: "store-1" });
    expect(u.staff?.id ?? null).toBeNull();
  });
  it("leaves an owner session as it is when the owner is acting", () => {
    expect(applyActingStaff(owner, { kind: "owner" })).toBe(owner);
  });
});
