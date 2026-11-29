import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { StoreLinks } from "@/components/riders/store-links";
import { StorePageClient } from "@/components/store/store-page-client";
import { getPosSession } from "@/lib/blink/session";
import { parseStoreTab } from "@/lib/store-required-actions";
import { getStore } from "./actions";

// Store settings, status, hours, delivery and documents — the Blink app's store screens for the till's store.
export default async function StorePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const [{ tab }, result] = await Promise.all([searchParams, getStore()]);

  return (
    <AuthGuard>
      <MainLayout>
        <StorePageClient
          initialStore={"store" in result ? result.store : null}
          initialError={"error" in result ? result.error : null}
          initialTab={parseStoreTab(tab)}
        />
        <StoreLinks />
      </MainLayout>
    </AuthGuard>
  );
}
