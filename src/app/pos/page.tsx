import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PosPageClient } from "@/components/pos/pos-page-client";
import { getSession } from "@/lib/auth";

/**
 * Thin page: no shop data is rendered on the server. The till reads this PC's local copy
 * (`useTillData`), so the same page shell works with or without internet and can be cached.
 */
export default async function PosPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <PosPageClient />
      </MainLayout>
    </AuthGuard>
  );
}
