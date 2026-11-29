import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { CreateStoreWizard } from "@/components/stores/create-store-wizard";
import { getPosSession } from "@/lib/blink/session";

// Create a store (owner only): the app's six-step flow. The new store lands under Blink's review.
export default async function NewStorePage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <CreateStoreWizard />
      </MainLayout>
    </AuthGuard>
  );
}
