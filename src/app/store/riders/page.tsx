import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { RidersPageClient } from "@/components/riders/riders-page-client";
import { getPosSession } from "@/lib/blink/session";
import { getDrivers } from "./actions";

// Manage Riders (owner / manager): the store's Blink riders, invitations and in-house drivers.
export default async function StoreRidersPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const result = await getDrivers();

  return (
    <AuthGuard>
      <MainLayout>
        <RidersPageClient
          initialDrivers={"drivers" in result ? result.drivers : []}
          initialError={"error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
