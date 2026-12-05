import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomersPageContainer } from "@/components/customers/customers-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

/** Thin page: no shop data is rendered on the server (the container reads this PC's copy), so the shell can be cached. */
export default async function CustomersPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <CustomersPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
