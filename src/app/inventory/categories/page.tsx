import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CategoriesPageData } from "@/components/inventory/categories-page-data";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: no shop data is rendered on the server; the screen reads this PC's copy. */
export default async function CategoriesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <CategoriesPageData />
      </MainLayout>
    </AuthGuard>
  );
}
