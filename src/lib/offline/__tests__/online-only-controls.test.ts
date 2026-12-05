import { describe, expect, it } from "vitest";

import { ONLINE_ONLY_CONTROLS, canUseOnlineOnly, ONLINE_ONLY_KEY, onlineOnlyControl, onlineOnlyFor } from "@/lib/offline/online-only-controls";

describe("online-only controls", () => {
  it("lists each control once, with the file that renders it", () => {
    const ids = ONLINE_ONLY_CONTROLS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of ONLINE_ONLY_CONTROLS) {
      expect(c.component).toMatch(/^src\/(components|app)\/.+\.tsx$/);
      expect(c.label.length).toBeGreaterThan(3);
    }
  });
  it("covers what decision 10 keeps online", () => {
    const ids = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "3A").map((c) => c.id);
    for (const id of ["batch_cost", "product_import", "product_export", "category_import", "photo_upload", "image_url_import", "price_history", "pricing_review", "product_discovery", "invoice_scan"]) {
      expect(ids).toContain(id);
    }
  });
  it("finds a control by id, and the ones of a component", () => {
    expect(onlineOnlyControl("batch_cost")?.component).toContain("product-stock-tab");
    expect(onlineOnlyControl("nope")).toBeUndefined();
    expect(onlineOnlyFor("src/components/inventory/product-image-picker.tsx").map((c) => c.id).sort()).toEqual(["image_url_import", "photo_upload"]);
  });
  it("all use the one shared text key", () => {
    expect(ONLINE_ONLY_KEY).toBe("sync.needsInternet");
  });
});

describe("canUseOnlineOnly", () => {
  it("treats the first, unfinished check as offline", () => {
    expect(["unknown", "offline", "online"].map((c) => canUseOnlineOnly(c as never))).toEqual([false, false, true]);
  });
});
