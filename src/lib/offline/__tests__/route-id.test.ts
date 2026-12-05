import { describe, expect, it } from "vitest";

import { routeIdFromPath, namedRecordOfPath } from "@/lib/offline/route-id";

describe("routeIdFromPath", () => {
  it("reads the id from the URL, not from the page that was cached", () => {
    expect(routeIdFromPath("/customers/abc", "/customers")).toBe("abc");
    expect(routeIdFromPath("/customers/abc/statement", "/customers")).toBe("abc");
    expect(routeIdFromPath("/customers/abc/", "/customers/")).toBe("abc");
    expect(routeIdFromPath("/customers/a%20b", "/customers")).toBe("a b");
  });
  it("is null on the list page or another section", () => {
    expect(routeIdFromPath("/customers", "/customers")).toBeNull();
    expect(routeIdFromPath("/debts/abc", "/customers")).toBeNull();
    expect(routeIdFromPath(null, "/customers")).toBeNull();
  });
});

describe("namedRecordOfPath", () => {
  it("names the record behind a supplier or customer detail page", () => {
    expect(namedRecordOfPath("/suppliers/217c46d9-426d-498b")).toEqual({ table: "suppliers", id: "217c46d9-426d-498b" });
    expect(namedRecordOfPath("/customers/c1/statement")).toEqual({ table: "customers", id: "c1" });
    expect(namedRecordOfPath("/suppliers")).toBeNull();
    expect(namedRecordOfPath("/inventory/x")).toBeNull();
  });
});
