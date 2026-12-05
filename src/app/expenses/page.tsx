import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { ExpensesPageContainer } from "@/components/expenses/expenses-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

/** Thin page: the list is read from this PC's copy, so the shell can be cached. */
export default async function ExpensesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <ExpensesPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
