"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import { getSession } from "@/lib/auth";
import { roundMoney } from "@/lib/money";
import {
  toCategory,
  toProduct,
  type ApiCategory,
  type ApiProduct,
  type ProductWithCategoryAndBarcodes,
} from "@/lib/blink/types/catalog";

import { PRODUCT_UNITS, type ProductExportRow } from "./product-csv";

/**
 * Fields the browser may set on a product.
 *
 * The owning store is never a form field: blink-server scopes every call to
 * the store in the session token. `price` is the TILL price; the optional
 * `onlinePrice` is what Blink customers pay (a different value is a price
 * suggestion that blink-server auto-accepts within ±20% or sends to review).
 */
const ProductSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  barcodes: z.array(z.string().min(1, "Barcode cannot be empty")).min(1, "At least one barcode is required"),
  price: z.coerce.number().positive("Till price must be greater than 0"),
  onlinePrice: z.coerce.number().positive("Online price must be greater than 0").optional(),
  stock: z.coerce.number().min(0, "Stock cannot be negative for items sold by EACH. For weighted items, this can be a decimal."),
  // Stock at or below this counts as low. Zero turns the warning off.
  minStock: z.coerce.number().min(0, "Low stock alert cannot be negative").optional().default(0),
  categoryId: z.string().optional().nullable(),
  unit: z.enum(PRODUCT_UNITS),
  image: z.string().url().optional().or(z.literal("")),
  productionDate: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  expectedUpdatedAt: z.string().optional(),
});

/** Optional `costPrice` field → number, or null when absent / not a usable amount. */
function readCostPrice(formData: FormData): number | null {
  const raw = formData.get("costPrice");
  if (raw === null || String(raw).trim() === "") return null;
  const parsed = Number.parseFloat(String(raw));
  // 0 means "no buying price entered" (the form's default).
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return roundMoney(parsed);
}

const dateOrNull = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s.slice(0, 10) : null;
};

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

/** Maps a failed create/update call to the `{ errors | message }` shape the form reads. */
function saveFailure(error: unknown, fallback: string): ProductSaveResult {
  const api = asApiError(error);
  if (!api) return { message: catalogError(error, fallback) };
  const field = (api.body as { field?: string } | undefined)?.field;
  if (api.code === "price_invalid") return { errors: { [field === "price" ? "price" : "onlinePrice"]: [api.message] } };
  if (api.code === "barcode_taken") return { errors: { barcodes: [api.message] } };
  if (api.code === "stale") return { message: api.message };
  return { message: api.message || fallback };
}

function readProductForm(formData: FormData, withId: boolean) {
  const values: Record<string, unknown> = {
    name: formData.get("name"),
    price: formData.get("price"),
    onlinePrice: formData.get("onlinePrice") || undefined,
    stock: formData.get("stock"),
    minStock: formData.get("minStock") ?? undefined,
    categoryId: formData.get("categoryId"),
    unit: formData.get("unit"),
    image: formData.get("image"),
    barcodes: formData.getAll("barcodes[]"),
    productionDate: formData.get("productionDate") || null,
    expiryDate: formData.get("expiryDate") || null,
    expectedUpdatedAt: formData.get("expectedUpdatedAt") || undefined,
  };
  if (withId) values.id = formData.get("id");
  if (values.categoryId === "null" || values.categoryId === "") values.categoryId = null;
  return ProductSchema.safeParse(values);
}

export async function addProduct(formData: FormData): Promise<ProductSaveResult> {
  const session = await getSession();
  if (!session) return { message: "Authentication error." };

  const parsed = readProductForm(formData, false);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const v = parsed.data;
  const costPrice = readCostPrice(formData);

  try {
    await blinkFetch("/pos/catalog/products", {
      method: "POST",
      body: {
        title: v.name,
        barcodes: v.barcodes,
        pos_price: roundMoney(v.price),
        online_price: v.onlinePrice,
        cost_price: costPrice,
        stock: v.stock,
        min_stock: v.minStock,
        category: v.categoryId ?? "",
        sale_unit: v.unit.toLowerCase(),
        image: v.image ?? "",
        production_date: dateOrNull(v.productionDate),
        expiry_date: dateOrNull(v.expiryDate),
      },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    return { success: true };
  } catch (error) {
    return saveFailure(error, "Failed to add product");
  }
}

export async function updateProduct(formData: FormData): Promise<ProductSaveResult> {
  const session = await getSession();
  if (!session) return { message: "Authentication error." };

  const parsed = readProductForm(formData, true);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const v = parsed.data;
  if (!v.id) return { message: "Product ID is missing." };
  const costPrice = readCostPrice(formData);

  try {
    await blinkFetch(`/pos/catalog/products/${encodeURIComponent(v.id)}`, {
      method: "PATCH",
      body: {
        title: v.name,
        barcodes: v.barcodes,
        pos_price: roundMoney(v.price),
        online_price: v.onlinePrice,
        // Only the submitted value: an absent field must not wipe the buying price.
        ...(costPrice !== null && { cost_price: costPrice }),
        // No `stock` here: it only changes through /stock/adjust.
        min_stock: v.minStock,
        category: v.categoryId ?? "",
        sale_unit: v.unit.toLowerCase(),
        image: v.image ?? "",
        production_date: dateOrNull(v.productionDate),
        expiry_date: dateOrNull(v.expiryDate),
        expected_updated_at: v.expectedUpdatedAt,
      },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    return { success: true };
  } catch (error) {
    if (asApiError(error)?.status === 404) return { message: "Product not found or access denied." };
    return saveFailure(error, "Failed to update product");
  }
}

export async function deleteProduct(productId: string) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  if (!productId) return { error: "No product was specified." };

  try {
    await blinkFetch(`/pos/catalog/products/${encodeURIComponent(productId)}`, { method: "DELETE" });
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    if (asApiError(error)?.status === 404) return { error: "Product not found or access denied." };
    return { error: catalogError(error, "Failed to delete product.") };
  }
}

export async function deleteMultipleProducts(productIds: string[]) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  if (!Array.isArray(productIds) || productIds.length === 0) return { error: "No products selected" };

  try {
    const { deleted } = await blinkFetch<{ deleted: number }>("/pos/catalog/products/delete-many", {
      method: "POST",
      body: { ids: productIds.slice(0, 1000) },
    });
    revalidatePath("/inventory");
    if (deleted < productIds.length) {
      return { success: true, count: deleted, error: `Could not delete ${productIds.length - deleted} products, they may already be gone.` };
    }
    return { success: true, count: deleted };
  } catch (error) {
    return { error: catalogError(error, "Failed to delete products.") };
  }
}

const CategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Category name is required"),
});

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

/** Adds a category, or renames one when `id` (the old name) is given — its products follow. */
export async function upsertCategory(formData: FormData): Promise<ProductSaveResult & { category?: import("@/lib/blink/types/catalog").Category }> {
  const session = await getSession();
  if (!session) return { message: "Authentication error." };

  const parsed = CategorySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { id, name } = parsed.data;

  try {
    const { categories } = await blinkFetch<{ categories: ApiCategory[] }>("/pos/catalog/categories", {
      method: "POST",
      body: { name: name.trim(), rename_from: id || undefined },
    });
    revalidatePath("/inventory/categories");
    revalidatePath("/inventory");
    revalidatePath("/product-discovery");
    const category = categories.find((c) => c.name === name.trim());
    return { success: true, category: category ? toCategory(category) : undefined };
  } catch (error) {
    const api = asApiError(error);
    if (api?.code === "name_taken") return { errors: { name: ["A category with this name already exists."] } };
    if (api?.status === 404) return { message: "Category not found or access denied." };
    return { message: catalogError(error, "Failed to save category.") };
  }
}

export async function deleteCategory(categoryId: string) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  if (!categoryId) return { error: "No category was specified." };

  try {
    await blinkFetch("/pos/catalog/categories/delete", { method: "POST", body: { name: categoryId } });
    revalidatePath("/inventory/categories");
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    if (asApiError(error)?.status === 404) return { error: "Category not found or access denied." };
    return { error: catalogError(error, "Failed to delete category.") };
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
