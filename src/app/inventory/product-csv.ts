import { z } from "zod";

import type { ProductWithCategoryAndBarcodes } from "@/types";

import { PRODUCT_UNITS } from "@/lib/blink/types/catalog";

export { PRODUCT_UNITS };

/**
 * One row of a product interchange file (CSV or JSON).
 *
 * This is the single definition shared by the importer and the exporter. It
 * lives outside `actions.ts` so the browser-side export can be built from the
 * *same* column list the server validates against — the export used to invent
 * its own header row, which is how it ended up emitting `barcode` and
 * `costPrice` columns that are not product fields at all.
 */
export const ProductImportRowSchema = z.object({
  name: z.string().min(1, "is required").max(200, "must be 200 characters or fewer"),
  // Barcodes are routinely parsed out of a spreadsheet as numbers, so a number
  // is accepted and stringified. `z.coerce.string()` is deliberately not used:
  // it turns a missing cell into the literal string "undefined".
  barcode: z
    .union([z.string(), z.number()], {
      errorMap: () => ({ message: "is required" }),
    })
    .transform((value) => String(value).trim())
    .pipe(z.string().min(1, "is required").max(64, "must be 64 characters or fewer")),
  price: z.coerce.number().finite("must be a number").min(0, "cannot be negative"),
  costPrice: z.coerce
    .number()
    .finite("must be a number")
    .min(0, "cannot be negative")
    .optional()
    .default(0),
  stock: z.coerce.number().finite("must be a number").min(0, "cannot be negative"),
  // No default, unlike the fields above: an absent column must leave an
  // existing product's alert level alone rather than silently resetting it to
  // 0, which would turn the warning off without anyone asking.
  minStock: z.coerce
    .number()
    .finite("must be a number")
    .min(0, "cannot be negative")
    .optional(),
  unit: z
    .enum(PRODUCT_UNITS, {
      errorMap: () => ({ message: `must be one of ${PRODUCT_UNITS.join(", ")}` }),
    })
    .optional()
    .default("EACH"),
  image: z.string().url("must be a valid URL").optional(),
});

export type ProductImportRow = z.infer<typeof ProductImportRowSchema>;

/**
 * The exported column set, in order.
 *
 * `satisfies` is what makes the round trip hold: a column the importer does not
 * accept cannot be added here without a compile error.
 */
export const PRODUCT_CSV_COLUMNS = [
  "name",
  "barcode",
  "price",
  "costPrice",
  "stock",
  "minStock",
  "unit",
  "image",
] as const satisfies readonly (keyof ProductImportRow)[];

export type ProductCsvColumn = (typeof PRODUCT_CSV_COLUMNS)[number];

/** An export row: every column above, already flattened to a printable value. */
export type ProductExportRow = Record<ProductCsvColumn, string | number>;

/**
 * Flattens a product into an importable row.
 *
 * `barcode` and `costPrice` are not columns on `Product`: the barcode lives in
 * `product.barcodes[]` and the cost in `product.priceHistory[]`. Reading them
 * off the product with a string index (the old `(p as any)[header]`) silently
 * produced an empty cell for both, and an empty `barcode` is rejected by the
 * importer — so an exported file could never be re-imported.
 */
export function toProductExportRow(product: ProductWithCategoryAndBarcodes): ProductExportRow {
  const latestCost = [...(product.priceHistory ?? [])].sort(
    (a, b) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime()
  )[0];

  return {
    name: product.name,
    barcode: product.barcodes[0]?.code ?? "",
    price: product.price,
    costPrice: latestCost?.price ?? 0,
    stock: product.stock,
    minStock: product.minStock,
    unit: product.unit,
    // The importer only accepts a valid URL, and treats a blank cell as absent.
    image: product.image ?? "",
  };
}

/** RFC 4180 quoting: wrap in quotes and double any quote inside. */
function escapeCsvValue(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/** Serialises products to a CSV the importer accepts back verbatim. */
export function productsToCsv(products: ProductWithCategoryAndBarcodes[]): string {
  return exportRowsToCsv(products.map(toProductExportRow));
}

/** Serialises already-built export rows. */
export function exportRowsToCsv(rows: ProductExportRow[]): string {
  return [
    PRODUCT_CSV_COLUMNS.join(","),
    ...rows.map((row) => PRODUCT_CSV_COLUMNS.map((column) => escapeCsvValue(row[column])).join(",")),
  ].join("\n");
}
