import { describe, expect, it } from "vitest";

import type { InvoiceScan, ScanLine } from "@/lib/blink/types/invoice-scan";
import { convertBasis, costPerUnit, costTrend, printedBasis, tvaRatePercent, unitQuantity } from "../math";
import {
  blankLine,
  buildSaveBody,
  initReview,
  lineIssues,
  paidNow,
  reviewCounts,
  reviewTotal,
  saveBlockers,
  type ReviewState,
} from "../review";

const prod = { id: "p1", title: "Huile", image_url: null, stock: 4, cost_price: 1220, pos_price: 1400, sale_unit: null };

function line(over: Partial<ScanLine> = {}): ScanLine {
  return {
    id: "l1",
    raw_name: "HUILE ELIO 5L",
    quantity: 10,
    unit_price: 1250,
    line_total: 12500,
    pack_size: 1,
    unit_quantity: 10,
    unit_cost: 1250,
    box: null,
    flags: [],
    match: { status: "matched", by: "alias", product: prod, candidates: [], library: null },
    ...over,
  };
}

function scan(over: Partial<InvoiceScan> = {}, lines: ScanLine[] = [line()]): InvoiceScan {
  return {
    id: "s1",
    status: "ready",
    error: null,
    source: "upload",
    created_at: "2026-12-05T10:00:00Z",
    pages: [],
    ocr_used: true,
    kind_suggestion: "supplier",
    header: {
      supplier_name: "El Baraka",
      supplier_tax_id: null,
      supplier_rc: null,
      supplier_phone: "0555",
      invoice_number: "FA-1",
      invoice_date: "2026-12-03",
      total_ht: 12500,
      total_tva: 2375,
      total_ttc: 14875,
      tva_rate: 19,
      amount_paid: null,
      boxes: {},
    },
    supplier_match: { supplier_id: "sup1", name: "El Baraka", phone: null, balance: 12000, by: "name" },
    checks: { lines_total: 12500, lines_match_total: true, duplicate: null },
    lines,
    ...over,
  };
}

const opts = { suppliers: [{ id: "sup1", name: "El Baraka", phone: "0555", balance: 12000 }], costBasis: "ht" as const };
const state = (s: InvoiceScan, patch: Partial<ReviewState> = {}) => ({ ...initReview(s, opts), ...patch });

describe("pack + basis math", () => {
  it("converts packs to units", () => {
    expect(unitQuantity(15, 6)).toBe(90);
    expect(unitQuantity(3, 0)).toBe(3);
    expect(costPerUnit(210, 6, "ht", "ht", 19)).toBe(35);
  });
  it("converts HT <-> TTC", () => {
    expect(convertBasis(100, "ht", "ttc", 19)).toBeCloseTo(119);
    expect(convertBasis(119, "ttc", "ht", 19)).toBeCloseTo(100);
    expect(convertBasis(100, "ht", "ttc", 0)).toBe(100);
  });
  it("reads the TVA rate", () => {
    expect(tvaRatePercent({ tva_rate: 19, total_ht: null, total_tva: null })).toBe(19);
    expect(tvaRatePercent({ tva_rate: 0.19, total_ht: null, total_tva: null })).toBeCloseTo(19);
    expect(tvaRatePercent({ tva_rate: null, total_ht: 1000, total_tva: 190 })).toBeCloseTo(19);
    expect(tvaRatePercent({ tva_rate: null, total_ht: null, total_tva: null })).toBe(0);
  });
  it("detects TTC printed prices", () => {
    expect(printedBasis(scan())).toBe("ht");
    expect(printedBasis(scan({ checks: { lines_total: 14875, lines_match_total: true, duplicate: null } }))).toBe("ttc");
  });
  it("trend vs previous cost", () => {
    expect(costTrend(1250, 1220)).toBe("up");
    expect(costTrend(75, 80)).toBe("down");
    expect(costTrend(75, null)).toBeNull();
  });
});

describe("review state", () => {
  it("defaults to a supplier purchase for a matched supplier and a pre-chosen product", () => {
    const st = state(scan());
    expect(st.kind).toBe("supplier");
    expect(st.supplier).toEqual({ mode: "existing", id: "sup1" });
    expect(st.lines[0].product?.type).toBe("existing");
  });
  it("direct when the supplier is unknown; preselect forces supplier", () => {
    const s = scan({ kind_suggestion: "direct", supplier_match: null });
    expect(state(s).kind).toBe("direct");
    expect(initReview(s, { ...opts, preselectSupplierId: "sup1" }).kind).toBe("supplier");
  });
  it("computes total in the chosen basis", () => {
    const s = scan();
    expect(reviewTotal(s, state(s))).toBe(12500);
    expect(reviewTotal(s, state(s, { costBasis: "ttc" }))).toBe(14875);
  });
  it("sums pack lines", () => {
    const s = scan({}, [line({ quantity: 15, unit_price: 210, pack_size: 6 })]);
    const st = state(s);
    expect(reviewTotal(s, st)).toBe(3150);
  });
});

describe("save rules", () => {
  it("allows a clean scan", () => {
    const s = scan();
    expect(saveBlockers(s, state(s))).toEqual([]);
  });
  it("blocks lines with no product (check / new)", () => {
    const s = scan({}, [line({ match: { status: "check", by: null, product: null, candidates: [], library: null } })]);
    expect(saveBlockers(s, state(s))).toContain("line_issues");
  });
  it("blocks unconfirmed flags until confirmed", () => {
    const s = scan({}, [line({ flags: ["qty_unsure"] })]);
    const st = state(s);
    expect(lineIssues(st.lines[0])).toContain("unconfirmed");
    expect(saveBlockers(s, st)).toContain("line_issues");
    st.lines[0] = { ...st.lines[0], confirmed: true };
    expect(saveBlockers(s, st)).toEqual([]);
  });
  it("needs totals + duplicate confirmation", () => {
    const s = scan({
      checks: {
        lines_total: 1,
        lines_match_total: false,
        duplicate: { kind: "supplier", id: "po1", invoice_number: "FA-1", date: "2026-11-01" },
      },
    });
    expect(saveBlockers(s, state(s))).toEqual(["totals_unconfirmed", "duplicate_unconfirmed"]);
    expect(saveBlockers(s, state(s, { totalsConfirmed: true, forceDuplicate: true }))).toEqual([]);
  });
  it("needs a supplier, new-supplier details, partial amount", () => {
    const s = scan({ supplier_match: null, kind_suggestion: "supplier" });
    expect(saveBlockers(s, state(s, { kind: "supplier" }))).toContain("no_supplier");
    expect(saveBlockers(s, state(s, { kind: "supplier", supplier: { mode: "new", name: "X", phone: "", taxId: "" } }))).toContain(
      "supplier_details"
    );
    const s2 = scan();
    expect(saveBlockers(s2, state(s2, { paymentMode: "partial", paymentAmount: null }))).toContain("payment_amount");
    expect(saveBlockers(s2, state(s2, { paymentMode: "partial", paymentAmount: 5000 }))).toEqual([]);
    expect(saveBlockers(s2, state(s2, { paymentMode: "partial", paymentAmount: 99999 }))).toContain("payment_amount");
  });
  it("a blank added line needs product and price", () => {
    const s = scan();
    const st = state(s);
    st.lines.push(blankLine());
    expect(lineIssues(st.lines[1])).toEqual(["no_product", "no_cost"]);
  });
});

describe("payment + counts", () => {
  it("paid now", () => {
    const s = scan();
    expect(paidNow(state(s), 1000)).toBe(1000);
    expect(paidNow(state(s, { paymentMode: "credit" }), 1000)).toBe(0);
    expect(paidNow(state(s, { paymentMode: "partial", paymentAmount: 400 }), 1000)).toBe(400);
    expect(paidNow(state(s, { kind: "direct" }), 1000)).toBe(1000);
  });
  it("counts", () => {
    const s = scan({}, [line(), line({ id: "l2", match: { status: "new", by: null, product: null, candidates: [], library: null } })]);
    expect(reviewCounts(state(s))).toEqual({ matched: 1, check: 1, created: 0 });
  });
});

describe("buildSaveBody", () => {
  it("builds a supplier body in sale units with the chosen basis", () => {
    const s = scan({}, [line({ quantity: 15, unit_price: 210, pack_size: 6, flags: ["qty_unsure"] })]);
    const st = state(s, { costBasis: "ttc", paymentMode: "partial", paymentAmount: 1000 });
    st.lines[0] = { ...st.lines[0], confirmed: true };
    const body = buildSaveBody(s, st);
    expect(body).toMatchObject({
      kind: "supplier",
      supplier_id: "sup1",
      invoice_number: "FA-1",
      invoice_date: "2026-12-03",
      payment: { mode: "partial", amount: 1000 },
    });
    expect(body.lines[0]).toMatchObject({
      line_id: "l1",
      pack_size: 6,
      quantity: 90,
      cost_price: 41.65,
      update_cost: true,
      product: { type: "existing", product_id: "p1" },
    });
    expect(body.force_duplicate).toBeUndefined();
    expect(body.vendor_name).toBeUndefined();
  });
  it("builds a direct body with a new product and a created supplier", () => {
    const s = scan({ supplier_match: null, kind_suggestion: "direct" }, [line()]);
    const st = state(s);
    st.lines[0] = { ...st.lines[0], product: { type: "new", title: " Huile ", pos_price: 1500 } };
    const direct = buildSaveBody(s, { ...st, kind: "direct", vendorName: "Marche" });
    expect(direct.vendor_name).toBe("Marche");
    expect(direct.payment).toBeUndefined();
    expect(direct.lines[0].product).toEqual({ type: "new", title: "Huile", pos_price: 1500 });
    const sup = buildSaveBody(s, {
      ...st,
      kind: "supplier",
      forceDuplicate: true,
      supplier: { mode: "new", name: "Baraka", phone: "0555", taxId: "" },
    });
    expect(sup.new_supplier).toEqual({ name: "Baraka", phone: "0555", tax_id: null });
    expect(sup.supplier_id).toBeUndefined();
    expect(sup.force_duplicate).toBe(true);
    expect(sup.payment).toEqual({ mode: "full" });
  });
});
