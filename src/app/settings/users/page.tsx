import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StaffPageClient } from "@/components/settings/staff-page-client";
import { getSession } from "@/lib/blink/session";

/** Thin page: the client reads the `settings.users` snapshot (owner + manager), so the shell is cached and the list opens offline. */
export default async function StaffPage() {
    const session = await getSession();
    if (!session) {
      redirect('/login');
    }

    return (
        <AuthGuard>
            <MainLayout>
                <OfflineRoleGate>
                    <StaffPageClient />
                </OfflineRoleGate>
            </MainLayout>
        </AuthGuard>
    );
}
