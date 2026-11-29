import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { StoresPageClient } from "@/components/stores/stores-page-client";
import { getPosSession } from "@/lib/blink/session";
import { getStoresPageData } from "./actions";

// My stores (owner only): every store of the account + the all-stores dashboard.
export default async function StoresPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const [{ view }, data] = await Promise.all([searchParams, getStoresPageData()]);
  const v = Array.isArray(view) ? view[0] : view;

  return (
    <AuthGuard>
      <MainLayout>
        <StoresPageClient data={data} initialView={v === "dashboard" ? "dashboard" : "stores"} />
      </MainLayout>
    </AuthGuard>
  );
}
