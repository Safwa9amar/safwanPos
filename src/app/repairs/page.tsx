import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { RepairsPageClient } from "@/components/repairs/repairs-page-client";
import { getSession } from "@/lib/blink/session";
import { getRepairFormOptions, getRepairJobs } from "./actions";

export default async function RepairsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [result, options] = await Promise.all([getRepairJobs(), getRepairFormOptions()]);

  return (
    <AuthGuard>
      <MainLayout>
        {"error" in result || "error" in options ? (
          <div className="p-4">Error: {"error" in result ? result.error : options.error}</div>
        ) : (
          <RepairsPageClient jobs={result.jobs} customers={options.customers} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
