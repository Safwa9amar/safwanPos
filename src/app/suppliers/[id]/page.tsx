import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SupplierDetailContainer } from "@/components/suppliers/supplier-detail-container";
import { getSession } from "@/lib/blink/session";

// The scan dialog (opened from here) runs the invoice read inside a server action (~5-15 s).
export const maxDuration = 60;

/** Thin page. It does not read `params`: the container takes the id from the URL, so one cached shell serves every supplier. */
export default async function SupplierDetailPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <SupplierDetailContainer />
      </MainLayout>
    </AuthGuard>
  );
}
