import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { StoreDetailClient } from "@/components/stores/store-detail-client";
import { StoreDetailError } from "@/components/stores/store-detail-error";
import { getPosSession } from "@/lib/blink/session";
import { getOwnedStore } from "../actions";

// Read-only overview of one store of the owner.
export default async function StoreDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const { id } = await params;
  const res = await getOwnedStore(id);
  if ("error" in res) {
    return (
      <AuthGuard>
        <MainLayout>
          <StoreDetailError message={res.error} />
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <StoreDetailClient store={res.store} currentId={session.tenantId} />
      </MainLayout>
    </AuthGuard>
  );
}
