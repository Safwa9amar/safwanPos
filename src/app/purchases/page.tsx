
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getProductOptions } from "@/app/suppliers/actions";
import { getDirectPurchases } from "./actions";
import { PurchasesPageClient } from "@/components/purchases/purchases-page-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

export default async function PurchasesPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [purchasesRes, productsRes] = await Promise.all([
    getDirectPurchases(),
    getProductOptions()
  ]);
  
  const error = purchasesRes.error || productsRes.error;
  
  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <PurchasesPageClient 
            initialPurchases={purchasesRes.purchases || []}
            allProducts={productsRes.products || []}
        />
      </MainLayout>
    </AuthGuard>
  );
}
