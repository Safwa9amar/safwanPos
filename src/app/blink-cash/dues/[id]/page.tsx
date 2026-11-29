import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { DuesDetailClient } from "@/components/blink-cash/dues-detail-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

import { getDues } from "../../actions";

export default async function DuesDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const { id } = await params;
  const result = await getDues();
  const tx = result.ok ? (result.data.transactions.find((x) => x.id === id) ?? null) : null;

  return (
    <AuthGuard>
      <MainLayout>
        <DuesDetailClient tx={tx} />
      </MainLayout>
    </AuthGuard>
  );
}
