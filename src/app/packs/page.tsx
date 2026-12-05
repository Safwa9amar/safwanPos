import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PacksPageData } from "@/components/packs/packs-page-data";
import { getSession } from "@/lib/blink/session";

/** Thin page: nothing of the shop is rendered on the server, so the shell can be cached for offline use. */
export default async function PacksPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // Owner / manager only (the server enforces it too).
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/");
  return (
    <AuthGuard>
      <MainLayout>
        <PacksPageData />
      </MainLayout>
    </AuthGuard>
  );
}
