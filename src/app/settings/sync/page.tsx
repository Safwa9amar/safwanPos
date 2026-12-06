import { Suspense } from "react";
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { SyncCentre } from "@/components/sync/sync-centre";
import { getSession } from "@/lib/auth";

export const metadata = { title: "Sync" };

/** Thin page: everything shown comes from the till's local database, so its shell is cached (registered in thin/settings.ts) and it opens offline. */
export default async function SyncPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <Suspense fallback={null}>
            <SyncCentre />
          </Suspense>
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
