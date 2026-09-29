
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";
import { getPersonTotals } from "@/lib/person-names";
import { redirect } from "next/navigation";
import { getIncomeEntries, getIncomeCategories } from "./actions";
import { IncomePageClient } from "@/components/income/income-page-client";


export default async function IncomePage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const [entriesResult, categoriesResult, people] = await Promise.all([
    getIncomeEntries(),
    getIncomeCategories(),
    getPersonTotals(session.tenantId),
  ]);

  const error = entriesResult.error || categoriesResult.error;

  return (
    <AuthGuard>
      <MainLayout>
        {error ? (
          <div className="p-4 text-destructive">{error}</div>
        ) : (
          <IncomePageClient 
            initialEntries={entriesResult.entries || []} 
            initialCategories={categoriesResult.categories || []}
            people={people}
          />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
