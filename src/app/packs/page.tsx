import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PacksPageClient } from "@/components/packs/packs-page-client";
import { getSession } from "@/lib/blink/session";

import { getPacksPageData } from "./actions";

export default async function PacksPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // Owner / manager only (the server enforces it too).
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/");

  const data = await getPacksPageData();

  return (
    <AuthGuard>
      <MainLayout>
        <PacksPageClient data={data} />
      </MainLayout>
    </AuthGuard>
  );
}
