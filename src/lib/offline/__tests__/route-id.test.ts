import { describe, expect, it } from "vitest";

import { routeIdFromPath } from "@/lib/offline/route-id";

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
