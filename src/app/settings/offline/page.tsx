import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineSettingsClient } from "@/components/settings/offline/offline-settings-client";
import { getSession } from "@/lib/blink/session";
import { getOfflineSettings } from "./actions";

export default async function OfflineSettingsPage() {
    const session = await getSession();
    if (!session) {
        redirect("/login");
    }
    // Owner and manager only (the server refuses the others too).
    if (session.posRole !== "owner" && session.posRole !== "manager") {
        redirect("/pos");
    }

    const { settings, error } = await getOfflineSettings();

    return (
        <AuthGuard>
            <MainLayout>
                <OfflineSettingsClient initialSettings={settings ?? null} loadError={error ?? null} />
            </MainLayout>
        </AuthGuard>
    );
}
