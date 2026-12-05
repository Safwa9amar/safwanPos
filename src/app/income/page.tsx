import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { IncomePageContainer } from "@/components/income/income-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

/** Thin page: the list is read from this PC's copy, so the shell can be cached. */
export default async function IncomePage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <IncomePageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
