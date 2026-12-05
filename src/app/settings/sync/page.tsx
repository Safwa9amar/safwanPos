import { Suspense } from "react";
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SyncCentre } from "@/components/sync/sync-centre";
import { getSession } from "@/lib/auth";

export const metadata = { title: "Sync" };

/** Thin page: everything shown comes from the till's local database, so it also opens offline once visited. */
export default async function SyncPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <Suspense fallback={null}>
          <SyncCentre />
        </Suspense>
      </MainLayout>
    </AuthGuard>
  );
}
