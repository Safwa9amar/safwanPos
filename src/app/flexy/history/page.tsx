import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { FlexyHistoryClient } from "@/components/flexy/flexy-history-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

export default async function FlexyHistoryPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole === "repair") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <FlexyHistoryClient canManage={session.posRole === "owner" || session.posRole === "manager"} />
      </MainLayout>
    </AuthGuard>
  );
}
