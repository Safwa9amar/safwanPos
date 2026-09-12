import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ProductDiscoveryClient } from "@/components/product-discovery/product-discovery-client";
import { getCategories } from "@/app/inventory/actions";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export default async function ProductDiscoveryPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const { categories, error } = await getCategories();

  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error loading categories: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <ProductDiscoveryClient categories={categories || []} />
      </MainLayout>
    </AuthGuard>
  );
}
