import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { InventoryPageData } from "@/components/inventory/inventory-page-data";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: no shop data is rendered on the server; the screen reads this PC's copy (useInventoryData). */
export default async function InventoryPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <InventoryPageData />
      </MainLayout>
    </AuthGuard>
  );
}
