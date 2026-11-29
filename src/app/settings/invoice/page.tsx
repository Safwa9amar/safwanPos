import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { InvoiceSettingsClient } from "@/components/settings/invoice/invoice-settings-client";
import { getCompanyProfile } from "@/app/settings/invoice/actions";
import { getSession } from "@/lib/blink/session";
import { redirect } from "next/navigation";

export default async function InvoiceSettingsPage() {
    const session = await getSession();
    if (!session) {
        redirect('/login');
    }

    const { profile, error } = await getCompanyProfile();

    if (error) {
        return (
            <AuthGuard>
                <MainLayout>
                    <div className="p-4">Error: {error}</div>
                </MainLayout>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <MainLayout>
                <InvoiceSettingsClient initialProfile={profile ?? null} />
            </MainLayout>
        </AuthGuard>
    );
}
