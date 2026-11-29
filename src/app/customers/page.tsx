import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getCustomers } from "./actions";
import { CustomersPageClient } from "@/components/customers/customers-page-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

export default async function CustomersPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const { customers, totalDebt, error } = await getCustomers();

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
        <CustomersPageClient initialCustomers={customers || []} totalDebt={totalDebt || 0} />
      </MainLayout>
    </AuthGuard>
  );
}
