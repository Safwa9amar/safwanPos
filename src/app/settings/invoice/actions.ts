"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";

/**
 * The company details printed on the tenant's receipts and invoices.
 *
 * Scoped on the tenant so staff print the shop owner's letterhead, and so the
 * profile cannot be read or rewritten by passing someone else's id — which is
 * what the previous `userId` argument allowed.
 */
export async function getCompanyProfile() {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    try {
        const profile = await prisma.companyProfile.findUnique({
            where: { userId: session.tenantId },
        });
        return { profile };
    } catch (error) {
        console.error("Failed to fetch company profile:", error);
        return { error: "Could not load company profile." };
    }
}

const ProfileSchema = z.object({
    name: z.string().optional(),
    logoUrl: z.string().url().optional().or(z.literal('')),
    address: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    website: z.string().url().optional().or(z.literal('')),
    taxId1Label: z.string().optional(),
    taxId1Value: z.string().optional(),
    taxId2Label: z.string().optional(),
    taxId2Value: z.string().optional(),
    invoiceTitle: z.string().optional(),
    invoiceFooter: z.string().optional(),
});


export async function upsertCompanyProfile(formData: FormData) {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    const data = Object.fromEntries(formData.entries());
    const validated = ProfileSchema.safeParse(data);

    if (!validated.success) {
        return { errors: validated.error.flatten().fieldErrors };
    }

    try {
        const profile = await prisma.companyProfile.upsert({
            where: { userId: session.tenantId },
            update: validated.data,
            create: {
                ...validated.data,
                userId: session.tenantId,
            },
        });
        revalidatePath('/settings/invoice');
        return { success: true, profile };
    } catch (error) {
        console.error("Error upserting company profile:", error);
        return { error: "Failed to save settings." };
    }
}
