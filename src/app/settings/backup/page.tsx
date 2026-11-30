import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { BackupClient } from "@/components/settings/backup/backup-client";
import { getSession } from "@/lib/blink/session";

export default async function BackupPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/pos");
  return (
    <AuthGuard>
      <MainLayout>
        <BackupClient />
      </MainLayout>
    </AuthGuard>
  );
}
