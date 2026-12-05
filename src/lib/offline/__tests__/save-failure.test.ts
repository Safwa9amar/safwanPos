import { describe, expect, it } from "vitest";

import { saveFailure } from "@/lib/offline/save-failure";

const t = (k: string, v?: Record<string, unknown>) => `${k}${v?.title ? `:${v.title}` : ""}`;

describe("saveFailure", () => {
  it("maps a code to the field the form shows it on, or to a message", () => {
    expect(saveFailure({ success: false, code: "barcode_taken", field: "barcodes", detail: "Rice" }, t)).toEqual({ errors: { barcodes: ["inventory.local.err.barcode_taken:Rice"] } });
    expect(saveFailure({ success: false, code: "name_taken", field: "name" }, t)).toEqual({ errors: { name: ["inventory.local.err.name_taken"] } });
    expect(saveFailure({ success: false, code: "forbidden" }, t)).toEqual({ message: "inventory.local.err.forbidden" });
    expect(saveFailure({ success: false, code: "offline_blocked" }, t)).toEqual({ message: "offline.blocked.error" });
  });
});
