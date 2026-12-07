import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { TillSettingsClient } from "@/components/settings/till/till-settings-client";
import { getSession } from "@/lib/blink/session";

/** Thin page: the client reads the `settings.till` snapshot, so the shell is cached and the page opens offline. */
export default async function TillSettingsPage() {
    const session = await getSession();
    if (!session) {
        redirect("/login");
    }
    // Owner and manager only (the server refuses the others too; the role gate does the same in the browser).
    if (session.posRole !== "owner" && session.posRole !== "manager") {
        redirect("/pos");
    }

    return (
        <AuthGuard>
            <MainLayout>
                <OfflineRoleGate>
                    <TillSettingsClient />
                </OfflineRoleGate>
            </MainLayout>
        </AuthGuard>
    );
}
