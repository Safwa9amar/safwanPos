import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerDetailContainer } from "@/components/customers/customer-detail-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

/** Thin page. It does not read `params`: the container takes the id from the URL, so one cached shell serves every customer. */
export default async function CustomerDetailPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <CustomerDetailContainer />
      </MainLayout>
    </AuthGuard>
  );
}
