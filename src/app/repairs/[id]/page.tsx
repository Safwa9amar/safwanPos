import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { RepairDetailClient } from "@/components/repairs/repair-detail-client";
import { getPosProfile, getSession } from "@/lib/blink/session";
import { getRepairFormOptions, getRepairJob } from "../actions";

export default async function RepairJobPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const [result, options, profile] = await Promise.all([getRepairJob(id), getRepairFormOptions(), getPosProfile()]);

  return (
    <AuthGuard>
      <MainLayout>
        {"error" in result || "error" in options ? (
          <div className="p-4">Error: {"error" in result ? result.error : options.error}</div>
        ) : (
          <RepairDetailClient job={result.job} products={options.products} shopName={profile?.store.name ?? null} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
