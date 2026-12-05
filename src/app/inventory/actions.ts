"use server";

import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import { getSession } from "@/lib/auth";
import {
  toCategory,
  toProduct,
  type ApiCategory,
  type ApiProduct,
  type ProductWithCategoryAndBarcodes,
} from "@/lib/blink/types/catalog";

import type { ProductExportRow } from "./product-csv";

export async function getProducts() {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };

  try {
    // Cost prices come back null for cashiers: this action also feeds the till page.
    const { products } = await blinkFetch<{ products: ApiProduct[] }>("/pos/catalog/products");
    return { products: products.map((p) => toProduct(p, session.tenantId)) as ProductWithCategoryAndBarcodes[] };
  } catch (error) {
    return { error: catalogError(error, "Failed to fetch products") };
  }
}

/** Products at or below their low-stock level (not out of stock). */
export async function getLowStockProducts() {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  try {
    const { products } = await blinkFetch<{ products: ApiProduct[] }>("/pos/catalog/products/low-stock");
    return { products: products.map((p) => toProduct(p, session.tenantId)) };
  } catch (error) {
    return { error: catalogError(error, "Failed to fetch products") };
  }
}

/** Products expiring within `days` (already-expired ones included), soonest first. */
export async function getExpiringProducts(days = 30) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  try {
    const { products } = await blinkFetch<{ products: ApiProduct[] }>("/pos/catalog/products/expiring", { query: { days } });
    return { products: products.map((p) => toProduct(p, session.tenantId)) };
  } catch (error) {
    return { error: catalogError(error, "Failed to fetch products") };
  }
}

/** One product by any of its barcodes (replaces `GET /api/products/[barcode]`). */
export async function getProductByBarcode(code: string) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  try {
    const { product } = await blinkFetch<{ product: ApiProduct }>(`/pos/catalog/products/barcode/${encodeURIComponent(code)}`);
    return { product: toProduct(product, session.tenantId) };
  } catch (error) {
    if (asApiError(error)?.status === 404) return { error: "Product not found" };
    return { error: catalogError(error, "Failed to fetch the product") };
  }
}

/**
 * Builds the rows for the inventory CSV/JSON export, cost prices included.
 * Pass the ids currently shown so the export honours the on-screen filter and sort.
 */
export async function getProductsForExport(productIds?: string[]) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };

  try {
    const { rows } = await blinkFetch<{
      rows: { name: string; barcode: string; price: number; cost_price: number; stock: number; min_stock: number; unit: string; image: string }[];
    }>("/pos/catalog/products/export", { query: { ids: productIds?.length ? productIds.slice(0, 200).join(",") : undefined } });
    const out: ProductExportRow[] = rows.map((r) => ({
      name: r.name,
      barcode: r.barcode,
      price: r.price,
      costPrice: r.cost_price,
      stock: r.stock,
      minStock: r.min_stock,
      unit: r.unit.toUpperCase(),
      image: r.image,
    }));
    return { rows: out };
  } catch (error) {
    return { error: catalogError(error, "Failed to build the export") };
  }
}

type FieldErrors = Record<string, string[] | undefined>;

/** What the product form reads back. */
export type ProductSaveResult = { success?: boolean; errors?: FieldErrors; message?: string };
/** What the import dialogs read back. */
export type ImportResult = {
  success?: boolean;
  error?: string;
  processed?: number;
  errors?: { row: number; error: string }[];
};

export async function getCategories() {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };

  try {
    const { categories } = await blinkFetch<{ categories: ApiCategory[] }>("/pos/catalog/categories");
    return { categories: categories.map(toCategory) };
  } catch (error) {
    return { error: catalogError(error, "Failed to fetch categories.") };
  }
}

/** Upper bound on a single import, so one request cannot pin the server. */
const MAX_IMPORT_ROWS = 5000;

/**
 * Bulk-imports products from a parsed CSV or JSON file. Rows are validated by
 * blink-server; an existing barcode updates that product (stock goes UP by the
 * file's quantity) and its till price, a new one is created like a manual product.
 */
export async function importProducts(rows: unknown): Promise<ImportResult> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated." };
  if (!Array.isArray(rows)) return { error: "The imported file must contain a list of products." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Too many rows: at most ${MAX_IMPORT_ROWS} products can be imported at once.` };
  if (rows.length === 0) return { success: true, processed: 0, errors: [] };

  try {
    const result = await blinkFetch<{ processed: number; errors: { row: number; error: string }[] }>("/pos/catalog/products/import", {
      method: "POST",
      body: { rows },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    return { success: true, ...result };
  } catch (error) {
    return { error: catalogError(error, "The import failed.") };
  }
}

/** Bulk-imports categories from a parsed CSV or JSON file (`name` column). */
export async function importCategories(rows: unknown): Promise<ImportResult> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated." };
  if (!Array.isArray(rows)) return { error: "The imported file must contain a list of categories." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Too many rows: at most ${MAX_IMPORT_ROWS} categories can be imported at once.` };
  if (rows.length === 0) return { success: true, processed: 0, errors: [] };

  try {
    const result = await blinkFetch<{ processed: number; errors: { row: number; error: string }[] }>("/pos/catalog/categories/import", {
      method: "POST",
      body: { rows },
    });
    revalidatePath("/inventory/categories");
    revalidatePath("/inventory");
    return { success: true, ...result };
  } catch (error) {
    return { error: catalogError(error, "The import failed.") };
  }
}
