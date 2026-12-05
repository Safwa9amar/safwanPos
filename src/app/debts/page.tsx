import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { DebtsPageContainer } from "@/components/debts/debts-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

/** Thin page: the overview is built from this PC's copy, so the shell can be cached. */
export default async function DebtsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <DebtsPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
