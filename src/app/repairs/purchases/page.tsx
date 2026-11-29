import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PurchasesPageClient } from "@/components/repairs/purchases/purchases-page-client";
import { getSession } from "@/lib/blink/session";
import { getPartPurchases } from "./actions";

export default async function RepairPurchasesPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const result = await getPartPurchases();

  return (
    <AuthGuard>
      <MainLayout>
        {"error" in result ? (
          <div className="p-4">Error: {result.error}</div>
        ) : (
          <PurchasesPageClient data={result} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
