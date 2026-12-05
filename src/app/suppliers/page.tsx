import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SuppliersContainer } from "@/components/suppliers/suppliers-container";
import { getSession } from "@/lib/blink/session";

/** Thin page: no shop data is rendered on the server (the container reads this PC's copy), so the shell can be cached. */
export default async function SuppliersPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <SuppliersContainer />
      </MainLayout>
    </AuthGuard>
  );
}
