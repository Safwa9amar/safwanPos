import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { CreateStorePage } from "@/components/stores/create-store-page";
import { getPosSession } from "@/lib/blink/session";

// Create a store (owner only): the app's six-step flow. The new store lands under Blink's review.
// Thin page: it opens offline and explains that creating a store needs the internet.
export default async function NewStorePage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate allow="owner">
          <CreateStorePage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
