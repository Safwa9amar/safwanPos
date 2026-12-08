import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CashSessionsPageClient } from "@/components/cash/cash-sessions-page-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getSession, sessionMay } from "@/lib/blink/session";

/** Thin page: the client reads the `cash.sessions` snapshot, so the shell is cached and the page opens offline. Owner and manager only. */
export default async function CashSessionsPage() {
    const session = await getSession();
    if (!session) {
        redirect("/login");
    }
    if (!(await sessionMay("cash_history"))) {
        redirect("/pos");
    }

    return (
        <AuthGuard>
            <MainLayout>
                <OfflineRoleGate>
                    <CashSessionsPageClient />
                </OfflineRoleGate>
            </MainLayout>
        </AuthGuard>
    );
}
