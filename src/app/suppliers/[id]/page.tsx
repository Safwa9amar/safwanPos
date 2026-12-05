
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getSupplierById, getProductOptions } from "../actions";
import { SupplierDetailPageClient } from "@/components/suppliers/supplier-detail-page-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

// The scan dialog (opened from here) runs the invoice read inside a server action (~5-15 s).
export const maxDuration = 60;

// Next 15 passes route params as a promise.
export default async function SupplierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const { id } = await params;

  const [supplierRes, productsRes] = await Promise.all([
    getSupplierById(id),
    getProductOptions()
  ]);

  const error = supplierRes.error || productsRes.error;

  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  if (!supplierRes.supplier) {
    return (
        <AuthGuard>
          <MainLayout>
            <div className="p-4">Supplier not found.</div>
          </MainLayout>
        </AuthGuard>
      );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <SupplierDetailPageClient 
          initialSupplier={supplierRes.supplier} 
          allProducts={productsRes.products || []} 
        />
      </MainLayout>
    </AuthGuard>
  );
}
