
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PosPageClient } from "@/components/pos/pos-page-client";
import { getProducts, getCategories } from "@/app/inventory/actions";
import { getCustomers } from "@/app/customers/actions";
import { getSellablePacks } from "@/app/pos/actions";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export default async function PosPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  // Each action resolves the tenant from the session itself; no id is passed
  // from here, and none can be passed from the browser.
  const [productsRes, categoriesRes, customersRes, packs] = await Promise.all([
    getProducts(),
    getCategories(),
    getCustomers(),
    getSellablePacks(),
  ]);
  
  const error = productsRes.error || categoriesRes.error || customersRes.error;
  
  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error loading data for POS: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <PosPageClient 
            initialProducts={productsRes.products || []} 
            categories={categoriesRes.categories || []} 
            customers={customersRes.customers || []}
            packs={packs}
        />
      </MainLayout>
    </AuthGuard>
  );
}
