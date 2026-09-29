
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getExpenses, getExpenseCategories } from "./actions";
import { ExpensesPageClient } from "@/components/expenses/expenses-page-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getPersonTotals } from "@/lib/person-names";

export default async function ExpensesPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [expensesResult, categoriesResult, people] = await Promise.all([
    getExpenses(),
    getExpenseCategories(),
    getPersonTotals(session.tenantId),
  ]);

  const error = expensesResult.error || categoriesResult.error;

  if (error) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="p-4">Error loading data: {error}</div>
        </MainLayout>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <MainLayout>
        <ExpensesPageClient 
          initialExpenses={expensesResult.expenses || []} 
          initialCategories={categoriesResult.categories || []} 
          people={people}
        />
      </MainLayout>
    </AuthGuard>
  );
}
