"use server";

import { revalidatePath } from "next/cache";
import { endOfDay, startOfDay } from "date-fns";

import { sanitizeReportHtml } from "@/components/reports/sanitize-report-html";
import type { SaleHistoryRow, SaleReturnReason, SaleReturnRecord } from "@/components/reports/sale-history-types";
import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { getSession, sessionMay } from "@/lib/blink/session";
import { toReturnedFields, toReturnErrorCode, toSaleReturnRecord, type SaleReturnErrorCode, type SaleReturnPatch } from "@/lib/blink/sale-returns";
import type { ApiReport, ApiSaleReturn, ApiSalesHistory, ApiSalesHistorySale, SaleCancelReason } from "@/lib/blink/types/reports";
import { packContentsLabel, toPackContents } from "@/lib/blink/types/sales";
import { parseStampSettings } from "@/lib/invoice/stamp-duty";
import { parseVatSettings } from "@/lib/vat";

/** The API's own error code (`network` = Blink was unreachable): lets the offline layer tell an outage from a refusal. */

/** Report languages blink-server writes in. Anything else falls back to English. */
function reportLanguage(language: string): "en" | "fr" | "ar" {
    const base = language.split("-")[0];
    return base === "fr" || base === "ar" ? base : "en";
}

/**
 * Generates an AI business report over the store's last 30 days.
 *
 * The data digest and the model call happen in blink-server (`POST /pos/reports/ai`, Blink's AI
 * provider). The reply is raw HTML built partly out of free text a cashier controls (product
 * names) and is later rendered with `dangerouslySetInnerHTML`, so it is sanitised HERE before it
 * is persisted (`POST /pos/reports/history`); the render sites sanitise again for older rows.
 * See sanitize-report-html.ts for the threat model.
 */
export async function getBusinessReport(language: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const { summary } = await blinkFetch<{ summary: string }>("/pos/reports/ai", {
            method: "POST",
            body: { language: reportLanguage(language) },
        });

        const safeSummary = sanitizeReportHtml(summary);
        if (safeSummary) {
            const reportTitle = `Business Report - ${new Date().toLocaleDateString()}`;
            await blinkFetch("/pos/reports/history", {
                method: "POST",
                body: { title: reportTitle, content: safeSummary },
            });
            revalidatePath("/reports/ai-history");
        }
        return { summary: safeSummary };
    } catch (error) {
        if (error instanceof BlinkApiError && error.code === "no_data") {
            return { summary: "No data available to generate a report." };
        }
        return { error: apiMessage(error, "Failed to generate business report."), code: codeOf(error) };
    }
}

/** Lists the signed-in store's sales, optionally narrowed to a date range. */
export async function getSalesHistory(options: { dateFrom?: Date; dateTo?: Date; } = {}) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    const { dateFrom, dateTo } = options;
    try {
        const { sales, store, settings } = await blinkFetch<ApiSalesHistory>("/pos/reports/sales", {
            query: {
                date_from: dateFrom ? startOfDay(dateFrom).toISOString() : undefined,
                date_to: dateTo ? endOfDay(dateTo).toISOString() : undefined,
            },
        });

        // The shop header printed on a reprint (store name/logo/phone + invoice settings).
        const companyProfile = {
            name: store.name,
            logoUrl: store.logo,
            phone: store.phone,
            address: settings.address ?? null,
            email: settings.email ?? null,
            website: settings.website ?? null,
            taxId1Label: settings.tax_id1_label ?? null,
            taxId1Value: settings.tax_id1_value ?? null,
            taxId2Label: settings.tax_id2_label ?? null,
            taxId2Value: settings.tax_id2_value ?? null,
            taxId3Label: settings.tax_id3_label ?? null,
            taxId3Value: settings.tax_id3_value ?? null,
            taxId4Label: settings.tax_id4_label ?? null,
            taxId4Value: settings.tax_id4_value ?? null,
            invoicePrefix: settings.invoice_prefix ?? null,
            invoiceTitle: settings.invoice_title ?? null,
            invoiceFooter: settings.invoice_footer ?? null,
            ...parseVatSettings(settings),
            ...parseStampSettings(settings),
        };

        const rows: SaleHistoryRow[] = sales.map((s) => ({
            id: s.id,
            receiptNo: s.receipt_no,
            saleDate: new Date(s.sale_date),
            totalAmount: s.total_amount,
            discount: s.discount,
            paymentType: s.payment_type.toUpperCase() as SaleHistoryRow["paymentType"],
            amountPaid: s.amount_paid,
            dueDate: s.due_date ? new Date(s.due_date) : null,
            customerId: s.customer_id,
            cancellation: s.cancelled_at
                ? {
                    at: new Date(s.cancelled_at),
                    byName: s.cancelled_by_name,
                    reason: s.cancel_reason,
                    note: s.cancel_note,
                    refundCash: s.refund_cash ?? 0,
                    refundCredit: s.refund_credit ?? 0,
                }
                : null,
            ...toReturnedFields(s),
            items: s.items.map((i) => ({
                id: i.id,
                returnedQuantity: i.returned_quantity ?? 0,
                isPack: !!i.pack_id || !!i.pack_items?.length,
                productId: i.product_id,
                quantity: i.quantity,
                price: i.price,
                discount: i.discount,
                product: {
                    // Pack lines list their contents so the history stays readable.
                    name: i.pack_items?.length
                        ? `${i.product_title} (${packContentsLabel(toPackContents(i.pack_items) ?? [])})`
                        : i.product_title,
                    unit: i.unit ?? "each",
                },
            })),
            customer: s.customer,
            cashier: s.cashier_name ? { name: s.cashier_name } : null,
            user: { name: store.name, companyProfile },
        }));
        return { sales: rows };
    } catch (error) {
        return { error: apiMessage(error, "Failed to load sales history."), code: codeOf(error) };
    }
}

/** Lists the saved AI reports belonging to the signed-in store. */
export async function getReportHistory() {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const { reports } = await blinkFetch<{ reports: ApiReport[] }>("/pos/reports/history");
        return {
            reports: reports.map((r) => ({
                id: r.id,
                title: r.title,
                content: r.content,
                createdAt: new Date(r.created_at),
            })),
        };
    } catch (error) {
        return { error: apiMessage(error, "Failed to load report history."), code: codeOf(error) };
    }
}

/** Deletes one saved AI report belonging to the signed-in store. */
export async function deleteReport(reportId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        await blinkFetch(`/pos/reports/history/${reportId}`, { method: "DELETE" });
        revalidatePath('/reports/ai-history');
        return { success: true };
    } catch (error) {
        return { error: apiMessage(error, "Failed to delete report."), code: codeOf(error) };
    }
}

/** What the server did for a cancelled sale (`POST /pos/sales/{id}/cancel`). */
export interface CancelSaleResult {
    receiptNo: string;
    restockedItems: number;
    refundCash: number;
    refundCredit: number;
}

/**
 * Cancels (refunds) a sale: stock goes back, the credit debt it created is reversed and the cash
 * to hand back is recorded. The sale stays in the history, flagged, and leaves every revenue and
 * stats figure.
 *
 * Stock, balances and the audit trail are written by one SQL function behind
 * `POST /pos/sales/{id}/cancel` (owner/manager only) — this action is just the gate +
 * revalidation. `code` lets the client show a translated message.
 */
export async function cancelSale(saleId: string, reason: SaleCancelReason, note?: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in.", code: "unauthenticated" as const };
    if (!(await sessionMay("sale_cancel"))) {
        return { error: "You are not authorized to perform this action.", code: "forbidden" as const };
    }

    try {
        const res = await blinkFetch<{
            receipt_no: string;
            restocked_items: number;
            refund_cash: number;
            refund_credit: number;
        }>(`/pos/sales/${saleId}/cancel`, {
            method: "POST",
            body: { reason, note: note?.trim() || undefined },
        });
        for (const path of ['/reports/history', '/inventory', '/stats', '/dashboard', '/home', '/', '/customers', '/debts']) {
            revalidatePath(path);
        }
        const result: CancelSaleResult = {
            receiptNo: res.receipt_no,
            restockedItems: res.restocked_items,
            refundCash: res.refund_cash,
            refundCredit: res.refund_credit,
        };
        return { success: true as const, result };
    } catch (error) {
        if (error instanceof BlinkApiError && error.status === 409) {
            return { error: error.message, code: "already_cancelled" as const };
        }
        return { error: apiMessage(error, "Failed to cancel sale."), code: "failed" as const };
    }
}

/** The lines of a return, as the dialog sends them. */
export interface ReturnSaleLineInput {
    saleItemId: string;
    quantity: number;
}

export interface ReturnSaleInput {
    /** Generated in the browser (`crypto.randomUUID()`): sending the same id again returns the stored return instead of returning twice. */
    returnId: string;
    lines: ReturnSaleLineInput[];
    reason: SaleReturnReason;
    note?: string;
    restock: boolean;
}

export type ReturnSaleResult =
    | { success: true; return: SaleReturnRecord; sale: SaleReturnPatch }
    | { success: false; error: string; code: SaleReturnErrorCode };

/**
 * Returns part of a sale (`POST /pos/sales/{id}/returns`, owner / manager): stock goes back when asked, the customer's
 * debt and the cash to hand back are worked out by the server. Online only. A network failure answers `code: "network"`
 * (the till says it needs the internet; nothing was saved).
 */
export async function returnSaleItems(saleId: string, body: ReturnSaleInput): Promise<ReturnSaleResult> {
    const session = await getSession();
    if (!session) return { success: false, error: "You are not signed in.", code: "failed" };
    if (!(await sessionMay("sale_return"))) {
        return { success: false, error: "You are not authorized to perform this action.", code: "forbidden" };
    }

    try {
        const res = await blinkFetch<{ return: ApiSaleReturn; sale: ApiSalesHistorySale }>(`/pos/sales/${saleId}/returns`, {
            method: "POST",
            body: {
                id: body.returnId,
                lines: body.lines.map((l) => ({ sale_item_id: l.saleItemId, quantity: l.quantity })),
                reason: body.reason,
                note: body.note?.trim() || undefined,
                restock: body.restock,
            },
        });
        for (const path of ['/reports/history', '/inventory', '/stats', '/dashboard', '/home', '/', '/customers', '/debts']) {
            revalidatePath(path);
        }
        const fields = toReturnedFields(res.sale);
        const itemQty: Record<string, number> = {};
        for (const i of res.sale.items ?? []) itemQty[i.id] = i.returned_quantity ?? 0;
        return { success: true, return: toSaleReturnRecord(res.return), sale: { ...fields, itemQty } };
    } catch (error) {
        const code = codeOf(error);
        return { success: false, error: apiMessage(error, "Failed to return the items."), code: toReturnErrorCode(code) };
    }
}
