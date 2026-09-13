
"use server";

import { generateBusinessReport } from "@/ai/flows/sales-reporting-tool";
import { sanitizeReportHtml } from "@/components/reports/sanitize-report-html";
import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney } from "@/lib/money";
import { endOfDay, startOfDay, subDays } from "date-fns";
import { revalidatePath } from "next/cache";

/**
 * The amount a sale is actually worth.
 *
 * `Sale.totalAmount` is the sum of the line items *before* the sale-level
 * discount, which is kept in its own column. Treating `totalAmount` as revenue
 * overstates takings by exactly the discount given, so every consumer must
 * subtract it.
 */
function netSaleAmount(sale: { totalAmount: number; discount: number }): number {
    return roundMoney(sale.totalAmount - sale.discount);
}

/**
 * Generates an AI business report over the tenant's last 30 days.
 *
 * The tenant is resolved from the session. It used to be a function argument,
 * and since a Server Action is a public HTTP endpoint any caller could pass
 * another shop's id and have the model summarise their books back to them.
 */
export async function getBusinessReport(language: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    const tenantId = session.tenantId;

    try {
        const thirtyDaysAgo = subDays(new Date(), 30);

        const sales = await prisma.sale.findMany({
            where: { userId: tenantId, saleDate: { gte: thirtyDaysAgo } },
            select: {
                id: true,
                saleDate: true,
                totalAmount: true,
                discount: true,
                items: {
                    select: {
                        productId: true,
                        quantity: true,
                        price: true,
                        product: { select: { name: true, stock: true } },
                    },
                },
            },
            orderBy: {
                saleDate: 'desc',
            },
        });

        const expenses = await prisma.expense.findMany({
             where: { userId: tenantId, expenseDate: { gte: thirtyDaysAgo } },
             select: { description: true, amount: true, expenseDate: true },
             orderBy: { expenseDate: 'desc' }
        });

        const purchaseOrders = await prisma.purchaseOrder.findMany({
             where: { userId: tenantId, orderDate: { gte: thirtyDaysAgo } },
             select: { id: true, orderDate: true, totalCost: true, status: true },
             orderBy: { orderDate: 'desc' }
        });


        if (sales.length === 0 && expenses.length === 0 && purchaseOrders.length === 0) {
            return { summary: "No data available to generate a report." };
        }

        const salesDataForAI = sales.map(sale => ({
            saleId: sale.id,
            date: sale.saleDate,
            // Net of the sale-level discount, so the model reasons about money
            // the shop actually took.
            total: netSaleAmount(sale),
            discount: sale.discount,
            items: sale.items.map(item => ({
                productId: item.productId,
                productName: item.product.name,
                quantitySold: item.quantity,
                pricePerItem: item.price,
                currentStock: item.product.stock,
            })),
        }));

        const expensesDataForAI = expenses.map(e => ({
            description: e.description,
            amount: e.amount,
            date: e.expenseDate
        }));

        const purchaseDataForAI = purchaseOrders.map(p => ({
            orderId: p.id,
            date: p.orderDate,
            totalCost: p.totalCost,
            status: p.status
        }));

        const report = await generateBusinessReport({
            salesData: JSON.stringify(salesDataForAI, null, 2),
            expenseData: JSON.stringify(expensesDataForAI, null, 2),
            purchaseData: JSON.stringify(purchaseDataForAI, null, 2),
            language: language,
        });

        /*
         * The model's answer is raw HTML built partly out of free text a
         * CASHIER controls (product names), and it is about to be stored and
         * then rendered with `dangerouslySetInnerHTML` in the owner's session.
         * Sanitise before it is persisted so the database never holds an
         * executable payload; the render sites sanitise again for rows written
         * before this existed. See sanitize-report-html.ts for the full threat
         * model.
         */
        const safeSummary = sanitizeReportHtml(report.summary);

        // Save the generated report to the database
        if (safeSummary) {
            const reportTitle = `Business Report - ${new Date().toLocaleDateString()}`;
            await prisma.report.create({
                data: {
                    title: reportTitle,
                    content: safeSummary,
                    userId: tenantId,
                }
            });
            revalidatePath('/reports/ai-history');
        }

        return { ...report, summary: safeSummary };

    } catch (error) {
        console.error("Failed to generate business report:", error);
        return { error: "Failed to generate business report." };
    }
}

/** Lists the signed-in tenant's sales, optionally narrowed to a date range. */
export async function getSalesHistory(options: { dateFrom?: Date; dateTo?: Date; } = {}) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    const { dateFrom, dateTo } = options;
    try {
        const sales = await prisma.sale.findMany({
            where: {
                userId: session.tenantId,
                saleDate: {
                    gte: dateFrom ? startOfDay(dateFrom) : undefined,
                    lte: dateTo ? endOfDay(dateTo) : undefined,
                },
            },
            include: {
                items: {
                    include: {
                        product: { select: { name: true, unit: true } },
                    },
                },
                customer: {
                    // `phone` is here so a row can be reprinted as a real
                    // receipt without a second round trip.
                    select: { name: true, phone: true },
                },
                /*
                 * The individual who rang the sale up. `user` below is the
                 * TENANT — the shop that owns the row — so it names the owner on
                 * every sale whoever was at the till. Null on sales made before
                 * cashier attribution existed, and on the owner's own sales.
                 */
                cashier: {
                    select: { name: true },
                },
                /*
                 * The shop and its invoice header (logo, address, tax IDs), so
                 * the history reprint renders the same <Receipt> the POS prints
                 * instead of a headerless PDF. Only the profile columns travel,
                 * never the user row itself (it carries the password hash).
                 */
                user: {
                    select: { name: true, companyProfile: true },
                },
            },
            orderBy: {
                saleDate: 'desc',
            },
        });
        return { sales };
    } catch (error) {
        console.error("Failed to fetch sales history:", error);
        return { error: "Failed to load sales history." };
    }
}

/** Lists the saved AI reports belonging to the signed-in tenant. */
export async function getReportHistory() {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const reports = await prisma.report.findMany({
            where: { userId: session.tenantId },
            orderBy: { createdAt: 'desc' },
        });
        return { reports };
    } catch (error) {
        console.error("Failed to fetch report history:", error);
        return { error: "Failed to load report history." };
    }
}

/** Deletes one saved AI report belonging to the signed-in tenant. */
export async function deleteReport(reportId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const report = await prisma.report.findFirst({
            where: { id: reportId, userId: session.tenantId },
            select: { id: true },
        });

        if (!report) {
            return { error: "Report not found or access denied." };
        }

        await prisma.report.delete({
            where: { id: report.id }
        });
        revalidatePath('/reports/ai-history');
        return { success: true };
    } catch (error) {
        console.error("Failed to delete report:", error);
        return { error: "Failed to delete report." };
    }
}


/**
 * Deletes a sale, restoring stock and reversing any credit it created.
 *
 * Two things used to be wrong here:
 *  - the tenant id and the id the ADMIN check was read from both came from the
 *    caller, so anyone could delete any shop's sales by passing an admin's id;
 *  - the customer credit reversal used `totalAmount - amountPaid` while the
 *    sale had booked the debt as `(totalAmount - discount) - amountPaid`, so
 *    deleting a discounted credit sale handed the customer the discount as a
 *    phantom credit.
 */
export async function deleteSale(saleId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    if (session.role !== 'ADMIN') {
        return { error: "You are not authorized to perform this action." };
    }

    try {
        const sale = await prisma.sale.findFirst({
            where: { id: saleId, userId: session.tenantId },
            select: {
                id: true,
                totalAmount: true,
                discount: true,
                amountPaid: true,
                paymentType: true,
                customerId: true,
                items: { select: { productId: true, quantity: true } },
            },
        });

        if (!sale) {
            return { error: "Sale not found or you do not have permission to delete it." };
        }

        await prisma.$transaction(async (tx) => {
            // Restore product stock
            for (const item of sale.items) {
                await tx.product.update({
                    where: { id: item.productId },
                    data: { stock: { increment: item.quantity } }
                });
            }

            // If it was a credit sale, reverse the customer balance change.
            // The sale only incremented the balance when the debt was positive,
            // so only decrement in the same case, and use the same net figure.
            if (sale.paymentType === 'CREDIT' && sale.customerId) {
                const debt = roundMoney(netSaleAmount(sale) - sale.amountPaid);
                if (debt > 0) {
                    await tx.customer.update({
                        where: { id: sale.customerId },
                        data: { balance: { decrement: debt } }
                    });
                }
            }

            // Delete the sale itself
            await tx.sale.delete({ where: { id: sale.id } });
        });

        revalidatePath('/reports/history');
        revalidatePath('/inventory');
        revalidatePath('/stats');
        if (sale.customerId) revalidatePath(`/customers/${sale.customerId}`);

        return { success: true };

    } catch (error) {
        console.error("Error deleting sale:", error);
        return { error: "Failed to delete sale." };
    }
}
