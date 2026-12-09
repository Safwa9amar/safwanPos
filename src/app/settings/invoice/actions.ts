"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { getSession } from "@/lib/blink/session";
import type { ApiSettings, CompanyProfile } from "@/lib/blink/types/settings";
import { parseStampSettings } from "@/lib/invoice/stamp-duty";
import { DEFAULT_VAT_RATE, parseVatSettings } from "@/lib/vat";

/**
 * `GET /pos/settings` → the view model the invoice form and print templates use.
 * Not exported: a "use server" module may only export async server actions.
 */
function toCompanyProfile({ store, settings }: ApiSettings): CompanyProfile {
    return {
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
}

/**
 * The company details printed on the store's receipts and invoices. The store comes from the
 * session token, so staff print the owner's letterhead and nobody can read another store's.
 */
export async function getCompanyProfile() {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    try {
        const profile = toCompanyProfile(await blinkFetch<ApiSettings>("/pos/settings"));
        return { profile };
    } catch (error) {
        return { error: apiMessage(error, "Could not load company profile."), code: codeOf(error) };
    }
}

// Name, logo and phone are the Blink store's own — edited in the Blink app, not here.
const ProfileSchema = z.object({
    address: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    website: z.string().url().optional().or(z.literal('')),
    taxId1Label: z.string().optional(),
    taxId1Value: z.string().optional(),
    taxId2Label: z.string().optional(),
    taxId2Value: z.string().optional(),
    taxId3Label: z.string().optional(),
    taxId3Value: z.string().optional(),
    taxId4Label: z.string().optional(),
    taxId4Value: z.string().optional(),
    invoicePrefix: z.string().regex(/^[A-Za-z0-9-]{1,8}$/).optional().or(z.literal('')),
    stampMode: z.enum(['none', 'cash']).optional(),
    stampRate: z.coerce.number().min(0).max(100).optional(),
    stampMin: z.coerce.number().min(0).optional(),
    stampMax: z.coerce.number().min(0).optional(),
    invoiceTitle: z.string().optional(),
    invoiceFooter: z.string().optional(),
    vatIncluded: z.string().optional(),
    vatRate: z.coerce.number().min(0).max(100).optional(),
});

export async function upsertCompanyProfile(formData: FormData) {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    // An omitted field is "clear it": the form only appends non-empty values.
    const raw = Object.fromEntries(formData.entries());
    const validated = ProfileSchema.safeParse(raw);
    if (!validated.success) {
        return { errors: validated.error.flatten().fieldErrors };
    }
    const v = validated.data;

    try {
        const out = await blinkFetch<ApiSettings>("/pos/settings", {
            method: "PUT",
            body: {
                address: v.address ?? "",
                email: v.email ?? "",
                website: v.website ?? "",
                tax_id1_label: v.taxId1Label ?? "",
                tax_id1_value: v.taxId1Value ?? "",
                tax_id2_label: v.taxId2Label ?? "",
                tax_id2_value: v.taxId2Value ?? "",
                tax_id3_label: v.taxId3Label ?? "",
                tax_id3_value: v.taxId3Value ?? "",
                tax_id4_label: v.taxId4Label ?? "",
                tax_id4_value: v.taxId4Value ?? "",
                invoice_prefix: v.invoicePrefix ?? "",
                ...(v.stampMode === undefined
                    ? {}
                    : v.stampMode === 'none'
                        ? { stamp_mode: 'none' }
                        : { stamp_mode: v.stampMode, stamp_rate: v.stampRate ?? 1, stamp_min: v.stampMin ?? 0, stamp_max: v.stampMax ?? null }),
                invoice_title: v.invoiceTitle ?? "",
                invoice_footer: v.invoiceFooter ?? "",
                ...(v.vatIncluded === undefined
                    ? {}
                    : v.vatIncluded === "true"
                        ? { vat_mode: "included", vat_rate: v.vatRate ?? DEFAULT_VAT_RATE }
                        : { vat_mode: "none" }),
            },
        });
        revalidatePath('/settings/invoice');
        return { success: true, profile: toCompanyProfile(out) };
    } catch (error) {
        return { error: apiMessage(error, "Failed to save settings."), code: codeOf(error) };
    }
}
