
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SalesHistoryClient } from "@/components/reports/sales-history-client";
import { getSalesHistory } from "@/app/reports/actions";
import { getSession } from "@/lib/blink/session";
import { redirect } from "next/navigation";
import { subDays } from "date-fns";

export default async function SalesHistoryPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  // Fetch initial data for the last 30 days
  const { sales, error } = await getSalesHistory({
    dateFrom: subDays(new Date(), 30),
    dateTo: new Date(),
  });

  return (
    <AuthGuard>
      <MainLayout>
        {error ? (
          <div className="p-4 text-destructive">{error}</div>
        ) : (
          <SalesHistoryClient initialSales={sales || []} />
        )}
      </MainLayout>
    </AuthGuard>
  );
}
