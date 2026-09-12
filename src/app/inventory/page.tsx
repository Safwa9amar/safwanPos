
import { AuthGuard } from "@/components/auth-guard";
import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import { MainLayout } from "@/components/main-layout";
import { getProducts, getCategories } from "./actions";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ProductWithCategoryAndBarcodes } from "@/types";

export default async function InventoryPage() {
  // The actions below resolve the tenant from the session themselves; this is
  // only here so a signed-out visitor lands on /login instead of an error box.
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [productsResult, categoriesResult] = await Promise.all([
    getProducts(),
    getCategories(),
  ]);

  const error = productsResult.error || categoriesResult.error;

  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error loading data: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <InventoryPageClient 
          initialProducts={productsResult.products as ProductWithCategoryAndBarcodes[] || []} 
          categories={categoriesResult.categories || []} 
        />
      </MainLayout>
    </AuthGuard>
  );
}
