import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { OperationDetailClient } from "@/components/earnings/operation-detail-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";
import { parseEarningsSearch } from "@/lib/blink/types/money";

import { getEarnings } from "../../actions";

export default async function OperationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const { id } = await params;
  const query = parseEarningsSearch(await searchParams);

  // The operation comes from the earnings response for the list's period; if it isn't there
  // (e.g. a bookmarked link), look in the widest window.
  let result = await getEarnings(query);
  let op = result.ok ? (result.data.operations.find((o) => o.id === id) ?? null) : null;
  if (!op && !(query.period === "this_year" && query.scope === "all")) {
    result = await getEarnings({ period: "this_year", scope: "all" });
    op = result.ok ? (result.data.operations.find((o) => o.id === id) ?? null) : null;
  }

  return (
    <AuthGuard>
      <MainLayout>
        <OperationDetailClient op={op} query={query} />
      </MainLayout>
    </AuthGuard>
  );
}
