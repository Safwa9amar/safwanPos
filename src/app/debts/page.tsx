import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { DebtsPageClient } from "@/components/debts/debts-page-client";
import { getSession } from "@/lib/blink/session";
import { getDebtsOverview } from "./actions";

export default async function DebtsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const result = await getDebtsOverview();

  return (
    <AuthGuard>
      <MainLayout>
        {"error" in result ? (
          <div className="p-4">Error: {result.error}</div>
        ) : (
          <DebtsPageClient overview={result.overview} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
