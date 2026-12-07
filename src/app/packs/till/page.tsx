import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PacksPageData } from "@/components/packs/packs-page-data";
import { getSession } from "@/lib/blink/session";

/** The same packs page as `/packs`, opened on the packs sold at the till (the Catalog entry). */
export default async function TillPacksPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/");
  return (
    <AuthGuard>
      <MainLayout>
        <PacksPageData initialFilter="pos" />
      </MainLayout>
    </AuthGuard>
  );
}
