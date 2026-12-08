import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { FlexyPageClient } from "@/components/flexy/flexy-page-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession, sessionMay } from "@/lib/blink/session";

/** Thin page (offline recipe): the frame only. The data comes from saved snapshots on the client, so this shell is cached. */
export default async function FlexyPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (!(await sessionMay("flexy"))) redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <FlexyPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
