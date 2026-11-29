import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { OperationsClient } from "@/components/earnings/operations-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";
import { parseEarningsSearch } from "@/lib/blink/types/money";

import { getEarnings, getScopeStores } from "../actions";

export default async function OperationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const query = parseEarningsSearch(await searchParams);
  const [result, stores] = await Promise.all([getEarnings(query), getScopeStores()]);

  return (
    <AuthGuard>
      <MainLayout>
        <OperationsClient result={result} query={query} stores={stores} />
      </MainLayout>
    </AuthGuard>
  );
}
