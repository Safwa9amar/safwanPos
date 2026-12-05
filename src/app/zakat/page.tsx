import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ZakatPageClient } from "@/components/zakat/zakat-page-client";
import { getSession } from "@/lib/blink/session";
import { getZakat } from "./actions";

export default async function ZakatPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const { data, error } = await getZakat();

  return (
    <AuthGuard>
      <MainLayout>
        {data ? <ZakatPageClient data={data} /> : <div className="p-4">Error loading data: {error}</div>}
      </MainLayout>
    </AuthGuard>
  );
}
