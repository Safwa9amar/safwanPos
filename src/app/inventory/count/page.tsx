import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { StockCountPageData } from "@/components/inventory/count/stock-count-page-data";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: no shop data is rendered on the server; the screen reads this PC's copy. */
export default async function StockCountPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <StockCountPageData />
      </MainLayout>
    </AuthGuard>
  );
}
