"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { roundMoney } from "@/lib/money";

const PRODUCT_UNITS = ["EACH", "KG", "G", "L", "ML"] as const;

/**
 * Fields the browser may set on a product.
 *
 * `userId` is deliberately absent. It used to be a form field, which meant a
 * caller could write products into any tenant simply by posting a different
 * id. The owning tenant is now resolved from the session on every call.
 */
const ProductSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  barcodes: z.array(z.string().min(1, "Barcode cannot be empty")).min(1, "At least one barcode is required"),
  price: z.coerce.number().min(0, "Price cannot be negative"),
  stock: z.coerce.number().min(0, "Stock cannot be negative for items sold by EACH. For weighted items, this can be a decimal."),
  categoryId: z.string().optional().nullable(),
  unit: z.enum(PRODUCT_UNITS),
  image: z.string().url().optional().or(z.literal('')),
  productionDate: z.coerce.date().optional().nullable(),
  expiryDate: z.coerce.date().optional().nullable(),
});

/**
 * Reads the optional `costPrice` field, which is stored as price history
 * rather than on the product. Returns `null` when absent or not a usable
 * amount, which is how the callers below signal "do not record a cost".
 */
function readCostPrice(formData: FormData): number | null {
  const raw = formData.get("costPrice");
  if (raw === null) return null;
  const parsed = Number.parseFloat(String(raw));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return roundMoney(parsed);
}

/**
 * Confirms a client-supplied category id belongs to `tenantId`.
 *
 * Without this, `addProduct`/`updateProduct` happily connected a product to
 * another tenant's category, leaking that category's name and silently
 * re-parenting rows across tenants.
 */
async function categoryBelongsToTenant(categoryId: string, tenantId: string) {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, userId: tenantId },
    select: { id: true },
  });
  return Boolean(category);
}

export async function getProducts() {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };

  try {
    const products = await prisma.product.findMany({
      where: { userId: session.tenantId },
      orderBy: { name: "asc" },
      include: { category: true, barcodes: true }
    });
    return { products };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch products" };
  }
}

export async function addProduct(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "Authentication error." };
  const tenantId = session.tenantId;

  const values: Record<string, unknown> = {
    name: formData.get('name'),
    price: formData.get('price'),
    stock: formData.get('stock'),
    categoryId: formData.get('categoryId'),
    unit: formData.get('unit'),
    image: formData.get('image'),
    barcodes: formData.getAll('barcodes[]'),
    productionDate: formData.get('productionDate'),
    expiryDate: formData.get('expiryDate'),
  };

  // This costPrice is for the initial price history entry.
  const costPrice = readCostPrice(formData);

  if (values.categoryId === 'null' || values.categoryId === '') {
    values.categoryId = null;
  }
  if (!values.productionDate) values.productionDate = null;
  if (!values.expiryDate) values.expiryDate = null;

  const validatedFields = ProductSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { name, barcodes, price, stock, categoryId, unit, image, productionDate, expiryDate } = validatedFields.data;

  try {
    if (categoryId && !(await categoryBelongsToTenant(categoryId, tenantId))) {
      return { errors: { categoryId: ["Category not found."] } };
    }

    // Check for barcode uniqueness
    const existingBarcodes = await prisma.barcode.findMany({
        where: { code: { in: barcodes }, userId: tenantId }
    });

    if(existingBarcodes.length > 0) {
        return {
            errors: {
                barcodes: [`Barcode(s) already exist: ${existingBarcodes.map(b => b.code).join(', ')}`]
            }
        }
    }

    await prisma.$transaction(async (tx) => {
        const newProduct = await tx.product.create({
          data: {
            name,
            price: roundMoney(price),
            stock,
            unit,
            image: image || null,
            productionDate,
            expiryDate,
            user: { connect: { id: tenantId } },
            ...(categoryId && { category: { connect: { id: categoryId } } }),
            barcodes: {
              create: barcodes.map(code => ({
                code,
                userId: tenantId,
              }))
            }
          },
        });

        if (costPrice !== null) {
            await tx.purchasePriceHistory.create({
                data: {
                    productId: newProduct.id,
                    price: costPrice,
                    userId: tenantId,
                }
            });
        }
    });

    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    return { success: true };
  } catch (error) {
    console.error(error);
    return { message: "Failed to add product" };
  }
}


export async function updateProduct(formData: FormData) {
    const session = await getSession();
    if (!session) return { message: "Authentication error." };
    const tenantId = session.tenantId;

    const values: Record<string, unknown> = {
        id: formData.get('id'),
        name: formData.get('name'),
        price: formData.get('price'),
        stock: formData.get('stock'),
        categoryId: formData.get('categoryId'),
        unit: formData.get('unit'),
        image: formData.get('image'),
        barcodes: formData.getAll('barcodes[]'),
        productionDate: formData.get('productionDate'),
        expiryDate: formData.get('expiryDate'),
    };

    // This costPrice is for updating the price history if it has changed.
    const costPrice = readCostPrice(formData);

    if (values.categoryId === 'null' || values.categoryId === '') {
      values.categoryId = null;
    }
    if (!values.productionDate) values.productionDate = null;
    if (!values.expiryDate) values.expiryDate = null;

    const validatedFields = ProductSchema.safeParse(values);

    if (!validatedFields.success) {
        return {
            errors: validatedFields.error.flatten().fieldErrors,
        };
    }

    const { id, name, barcodes, price, stock, categoryId, unit, image, productionDate, expiryDate } = validatedFields.data;

    if (!id) return { message: "Product ID is missing." };

    try {
        const productToUpdate = await prisma.product.findFirst({
            where: { id, userId: tenantId },
            include: { priceHistory: { orderBy: { purchaseDate: 'desc'}, take: 1 }}
        });

        if (!productToUpdate) {
            return { message: "Product not found or access denied." };
        }

        if (categoryId && !(await categoryBelongsToTenant(categoryId, tenantId))) {
            return { errors: { categoryId: ["Category not found."] } };
        }

        const existingBarcode = await prisma.barcode.findFirst({
            where: {
                code: { in: barcodes },
                userId: tenantId,
                NOT: { productId: id }
            }
        });

        if(existingBarcode) {
            return {
                errors: {
                    barcodes: [`Barcode ${existingBarcode.code} is already in use by another product.`]
                }
            }
        }

        await prisma.$transaction(async (tx) => {
            // Update product details
            await tx.product.update({
                where: { id },
                data: {
                    name,
                    price: roundMoney(price),
                    stock,
                    categoryId: categoryId || null,
                    unit,
                    image: image || null,
                    productionDate,
                    expiryDate
                },
            });
            // Delete old barcodes
            await tx.barcode.deleteMany({
                where: { productId: id }
            });
            // Create new barcodes
            await tx.barcode.createMany({
                data: barcodes.map((code) => ({
                    code,
                    productId: id,
                    userId: tenantId,
                }))
            });

            // Check if cost price has changed and add a new history entry
            const latestCost = productToUpdate.priceHistory[0]?.price;
            if (costPrice !== null && latestCost !== costPrice) {
                 await tx.purchasePriceHistory.create({
                    data: {
                        productId: id,
                        price: costPrice,
                        userId: tenantId,
                    }
                });
            }
        })

        revalidatePath("/inventory");
        revalidatePath("/pos");
        revalidatePath("/suppliers");
        return { success: true };

    } catch (error) {
        console.error(error);
        return { message: "Failed to update product" };
    }
}

export async function deleteProduct(productId: string) {
    const session = await getSession();
    if (!session) return { error: "User not authenticated" };
    if (!productId) return { error: "No product was specified." };

    try {
        const productToDelete = await prisma.product.findFirst({
            where: { id: productId, userId: session.tenantId },
            select: { id: true },
        });
        if (!productToDelete) return { error: "Product not found or access denied." };

        await prisma.product.delete({ where: { id: productToDelete.id } })
        revalidatePath('/inventory');
        return { success: true }
    } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'P2003' || code === 'P2025') {
            return { error: "Cannot delete this product because it is part of a past sale or doesn't exist." };
        }
        console.error(error);
        return { error: 'Failed to delete product.' }
    }
}

export async function deleteMultipleProducts(productIds: string[]) {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return { error: "No products selected" };
  }

  try {
    const result = await prisma.product.deleteMany({
      where: {
        id: {
          in: productIds,
        },
        userId: session.tenantId,
      },
    });

    if (result.count < productIds.length) {
      // This could happen if some products are already deleted, belong to another
      // tenant, or have relations that prevent deletion (like sales).
       revalidatePath('/inventory');
      return { success: true, count: result.count, error: `Could not delete ${productIds.length - result.count} products, they may be part of a past sale.` };
    }

    revalidatePath('/inventory');
    return { success: true, count: result.count };

  } catch (error) {
    if ((error as { code?: string }).code === 'P2003') {
        return { error: "Could not delete some products because they are part of past sales." };
    }
    console.error(error);
    return { error: 'Failed to delete products.' };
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
        const categories = await prisma.category.findMany({
            where: { userId: session.tenantId },
            orderBy: { name: 'asc' },
        });
        return { categories };
    } catch (error) {
        console.error(error);
        return { error: "Failed to fetch categories." };
    }
}

export async function upsertCategory(formData: FormData) {
    const session = await getSession();
    if (!session) return { message: "Authentication error." };
    const tenantId = session.tenantId;

    const values = Object.fromEntries(formData.entries());
    const validatedFields = CategorySchema.safeParse(values);

    if (!validatedFields.success) {
        return { errors: validatedFields.error.flatten().fieldErrors };
    }

    const { id, name } = validatedFields.data;

    try {
        const existingCategory = await prisma.category.findFirst({
            where: {
                name: {
                    equals: name,
                },
                userId: tenantId,
                NOT: { id: id || undefined }
            }
        });

        if (existingCategory) {
            return { errors: { name: ["A category with this name already exists."] }};
        }

        if (id) {
            const categoryToUpdate = await prisma.category.findFirst({
                where: { id, userId: tenantId },
                select: { id: true },
            });
            if (!categoryToUpdate) return { message: "Category not found or access denied." };
        }

        const category = await prisma.category.upsert({
            where: { id: id || '' },
            create: { name, userId: tenantId },
            update: { name }
        });
        revalidatePath('/inventory/categories');
        revalidatePath('/inventory');
        revalidatePath('/product-discovery');
        return { success: true, category };
    } catch (error) {
        console.error(error);
        return { message: "Failed to save category." };
    }
}

export async function deleteCategory(categoryId: string) {
    const session = await getSession();
    if (!session) return { error: "User not authenticated" };
    if (!categoryId) return { error: "No category was specified." };
    const tenantId = session.tenantId;

    try {
        const categoryToDelete = await prisma.category.findFirst({
            where: { id: categoryId, userId: tenantId },
            select: { id: true },
        });
        if (!categoryToDelete) return { error: "Category not found or access denied." };

        await prisma.product.updateMany({
            where: { categoryId, userId: tenantId },
            data: { categoryId: null }
        });

        await prisma.category.delete({
            where: { id: categoryToDelete.id }
        });
        revalidatePath('/inventory/categories');
        revalidatePath('/inventory');
        return { success: true };
    } catch (error) {
        console.error(error);
        return { error: 'Failed to delete category.' };
    }
}

/** Upper bound on a single import, so one request cannot pin the database. */
const MAX_IMPORT_ROWS = 5000;

/**
 * Normalises one parsed row before validation.
 *
 * CSV cells always arrive as strings, and Papa Parse emits `""` for an empty
 * cell. Dropping blanks here is what lets the optional fields below fall back
 * to their defaults instead of failing as "not a number".
 */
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

const ProductImportRowSchema = z.object({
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
  unit: z
    .enum(PRODUCT_UNITS, {
      errorMap: () => ({ message: `must be one of ${PRODUCT_UNITS.join(", ")}` }),
    })
    .optional()
    .default("EACH"),
  image: z.string().url("must be a valid URL").optional(),
});

const CategoryImportRowSchema = z.object({
  name: z.string().min(1, "is required").max(100, "must be 100 characters or fewer"),
});

/** Turns a Zod failure into a single line a person can act on. */
function formatRowError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join(".");
      return field ? `${field} ${issue.message}` : issue.message;
    })
    .join("; ");
}

/**
 * Bulk-imports products from a parsed CSV or JSON file.
 *
 * Every row is validated against {@link ProductImportRowSchema} before it
 * reaches Prisma — the previous version took `any[]` and spread it straight
 * into `product.create`, so a crafted file could set arbitrary columns — and
 * the owning tenant comes from the session rather than from an argument.
 */
export async function importProducts(rows: unknown) {
    const session = await getSession();
    if (!session) {
        return { error: "User not authenticated." };
    }
    const tenantId = session.tenantId;

    if (!Array.isArray(rows)) {
        return { error: "The imported file must contain a list of products." };
    }
    if (rows.length > MAX_IMPORT_ROWS) {
        return { error: `Too many rows: at most ${MAX_IMPORT_ROWS} products can be imported at once.` };
    }

    let processed = 0;
    const errors: { row: number, error: string }[] = [];

    for (const [index, row] of rows.entries()) {
        const validated = ProductImportRowSchema.safeParse(normalizeRow(row));
        if (!validated.success) {
            errors.push({ row: index + 1, error: formatRowError(validated.error) });
            continue;
        }

        const { barcode, costPrice, name, price, stock, unit, image } = validated.data;
        try {
            await prisma.$transaction(async (tx) => {
                const existingBarcode = await tx.barcode.findUnique({
                    where: { code_userId: { code: barcode, userId: tenantId } },
                    select: { productId: true },
                });

                let productId: string;
                if (existingBarcode) {
                    // Update existing product. The barcode is looked up on the
                    // tenant's own unique index, so the product it points at is
                    // guaranteed to belong to this tenant.
                    const updated = await tx.product.update({
                        where: { id: existingBarcode.productId },
                        data: {
                            name,
                            price: roundMoney(price),
                            stock: { increment: stock }, // Increment stock for existing products
                            unit,
                            image: image ?? null,
                        },
                        select: { id: true },
                    });
                    productId = updated.id;
                } else {
                    // Create new product
                    const created = await tx.product.create({
                        data: {
                            name,
                            price: roundMoney(price),
                            stock,
                            unit,
                            image: image ?? null,
                            userId: tenantId,
                            barcodes: {
                                create: { code: barcode, userId: tenantId }
                            }
                        },
                        select: { id: true },
                    });
                    productId = created.id;
                }

                // Add to price history
                await tx.purchasePriceHistory.create({
                    data: {
                        productId,
                        price: roundMoney(costPrice),
                        userId: tenantId,
                    }
                });
            });

            processed++;
        } catch (e) {
            errors.push({
                row: index + 1,
                error: e instanceof Error ? e.message : "Failed to upsert product.",
            });
        }
    }

    revalidatePath("/inventory");
    revalidatePath("/pos");

    return { success: true, processed, errors };
}


/**
 * Bulk-imports categories from a parsed CSV or JSON file. Rows are validated
 * and the owning tenant comes from the session, not from an argument.
 */
export async function importCategories(rows: unknown) {
    const session = await getSession();
    if (!session) {
        return { error: "User not authenticated." };
    }
    const tenantId = session.tenantId;

    if (!Array.isArray(rows)) {
        return { error: "The imported file must contain a list of categories." };
    }
    if (rows.length > MAX_IMPORT_ROWS) {
        return { error: `Too many rows: at most ${MAX_IMPORT_ROWS} categories can be imported at once.` };
    }

    let processed = 0;
    const errors: { row: number, error: string }[] = [];

    for (const [index, row] of rows.entries()) {
        const validated = CategoryImportRowSchema.safeParse(normalizeRow(row));
        if (!validated.success) {
            errors.push({ row: index + 1, error: formatRowError(validated.error) });
            continue;
        }

        const { name } = validated.data;
        try {
            await prisma.category.upsert({
                where: { name_userId: { name, userId: tenantId } },
                update: {},
                create: {
                    name,
                    userId: tenantId,
                },
            });
            processed++;
        } catch (e) {
            errors.push({
                row: index + 1,
                error: e instanceof Error ? e.message : "Failed to upsert category.",
            });
        }
    }

    revalidatePath("/inventory/categories");
    revalidatePath("/inventory");

    return { success: true, processed, errors };
}
