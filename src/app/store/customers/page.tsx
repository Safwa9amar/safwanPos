import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { CustomersPageClient } from "@/components/private-customers/customers-page-client";
import { getPosSession } from "@/lib/blink/session";
import { getCustomers, getVisibility } from "./actions";

// Private-store customers (owner / manager): the Private switch, requests, members and the invite link.
export default async function StoreCustomersPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const vis = await getVisibility();
  const isPrivate = "visibility" in vis && vis.visibility === "private";
  const list = isPrivate ? await getCustomers("", 1) : null;

  return (
    <AuthGuard>
      <MainLayout>
        <CustomersPageClient
          storeName={"name" in vis ? vis.name : ""}
          initialVisibility={"visibility" in vis ? vis.visibility : "public"}
          initialList={list && "list" in list ? list.list : null}
          initialError={"error" in vis ? vis.error : list && "error" in list ? list.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
