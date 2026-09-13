import Papa from "papaparse";
import { describe, expect, it } from "vitest";

import {
  PRODUCT_CSV_COLUMNS,
  ProductImportRowSchema,
  productsToCsv,
  toProductExportRow,
} from "../product-csv";
import type { ProductWithCategoryAndBarcodes } from "@/types";

function priceEntry(id: string, productId: string, price: number, purchaseDate: string) {
  return {
    id,
    productId,
    price,
    purchaseDate: new Date(purchaseDate),
    userId: "owner",
    purchaseOrderItemId: null,
    directPurchaseItemId: null,
  };
}

/**
 * Products shaped exactly as `getProducts` returns them (category + barcodes +
 * the most recent price history entry), mirroring the seeded catalogue: an
 * every-unit product, a weighted one, one that is out of stock, one with a
 * low-stock alert set, and one whose name contains the characters that break
 * naive CSV quoting.
 */
function makeProduct(
  overrides: Partial<ProductWithCategoryAndBarcodes> & { name: string }
): ProductWithCategoryAndBarcodes {
  const id = overrides.id ?? overrides.name;
  const base = {
    id,
    price: 60,
    stock: 120,
    minStock: 0,
    unit: "EACH",
    image: null,
    productionDate: null,
    expiryDate: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    categoryId: null,
    userId: "owner",
    category: null,
    barcodes: [
      {
        id: `${id}-bc`,
        code: "6130001000015",
        productId: id,
        userId: "owner",
      },
    ],
    priceHistory: [priceEntry(`${id}-ph`, id, 45, "2026-08-01T00:00:00.000Z")],
  };
  return { ...base, ...overrides } as ProductWithCategoryAndBarcodes;
}

const products: ProductWithCategoryAndBarcodes[] = [
  makeProduct({ name: "Mineral Water 1.5L" }),
  makeProduct({
    name: "Dates (loose)",
    unit: "KG",
    stock: 25.5,
    minStock: 30,
    price: 890,
    image: "https://example.com/dates.png",
  }),
  makeProduct({ name: "Bleach 1L", stock: 0, price: 150 }),
  makeProduct({
    name: 'Chips "Extra", 150g',
    minStock: 10,
    priceHistory: [
      // Deliberately out of order: the exporter must pick the newest cost.
      priceEntry("old", "chips", 62, "2026-01-01T00:00:00.000Z"),
      priceEntry("new", "chips", 85, "2026-09-01T00:00:00.000Z"),
    ],
  }),
];

/** The importer's own normalisation, so the test exercises the real path. */
function normalizeRow(row: unknown): Record<string, unknown> {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return {};
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") normalized[key.trim()] = trimmed;
      continue;
    }
    normalized[key.trim()] = value;
  }
  return normalized;
}

describe("product CSV export", () => {
  it("reads the barcode and the latest cost price off the relations", () => {
    const row = toProductExportRow(products[3]);
    expect(row.barcode).toBe("6130001000015");
    expect(row.costPrice).toBe(85);
  });

  it("exports the minimum stock level", () => {
    expect(toProductExportRow(products[1]).minStock).toBe(30);
  });

  it("emits exactly the columns the importer accepts", () => {
    const [header] = productsToCsv(products).split("\n");
    expect(header).toBe("name,barcode,price,costPrice,stock,minStock,unit,image");
    for (const column of PRODUCT_CSV_COLUMNS) {
      expect(ProductImportRowSchema.shape).toHaveProperty(column);
    }
  });

  it("round-trips: every exported row re-validates through the import schema", () => {
    const csv = productsToCsv(products);
    const parsed = Papa.parse(csv, { header: true, skipEmptyLines: true });

    expect(parsed.errors).toEqual([]);
    expect(parsed.data).toHaveLength(products.length);

    const validated = (parsed.data as unknown[]).map((row) =>
      ProductImportRowSchema.safeParse(normalizeRow(row))
    );

    expect(validated.filter((result) => !result.success)).toEqual([]);

    // The values survive the trip, not just the shape.
    const first = validated[0];
    expect(first.success && first.data).toMatchObject({
      name: "Mineral Water 1.5L",
      barcode: "6130001000015",
      price: 60,
      costPrice: 45,
      stock: 120,
      minStock: 0,
      unit: "EACH",
    });

    // A quoted comma and an embedded quote come back intact.
    const quoted = validated[3];
    expect(quoted.success && quoted.data.name).toBe('Chips "Extra", 150g');

    // A blank image cell is dropped rather than failing the URL check, and the
    // URL that is set survives.
    expect(first.success && first.data.image).toBeUndefined();
    const weighted = validated[1];
    expect(weighted.success && weighted.data.image).toBe("https://example.com/dates.png");
    expect(weighted.success && weighted.data.unit).toBe("KG");
    expect(weighted.success && weighted.data.stock).toBe(25.5);
  });

  it("leaves minStock undefined when the column is absent", () => {
    // A hand-made file without the column must not reset a product's alert
    // level; the importer only writes minStock when the row carried one.
    const parsed = ProductImportRowSchema.safeParse(
      normalizeRow({ name: "Ad hoc", barcode: "123", price: "10", stock: "4", minStock: "" })
    );
    expect(parsed.success && parsed.data.minStock).toBeUndefined();
  });

  it("round-trips the JSON export the same way", () => {
    const rows = JSON.parse(JSON.stringify(products.map(toProductExportRow)));
    for (const row of rows) {
      expect(ProductImportRowSchema.safeParse(normalizeRow(row)).success).toBe(true);
    }
  });
});
