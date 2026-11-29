import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getCustomerById } from "../actions";
import { CustomerDetailPageClient } from "@/components/customers/customer-detail-page-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

export default async function CustomerDetailPage({
  params,
}: {
  // Next.js 15 hands route params to the page as a promise.
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  const { id } = await params;
  const { customer, shopName, error } = await getCustomerById(id);

  return (
    <AuthGuard>
      <MainLayout>
        {error ? (
            <div className="p-4">Error: {error}</div>
        ) : !customer ? (
            <div className="p-4">Customer not found.</div>
        ) : (
            <CustomerDetailPageClient initialCustomer={customer} shopName={shopName ?? null} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
