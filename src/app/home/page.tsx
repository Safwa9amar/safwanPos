import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { HomePageClient } from "@/components/home/home-page-client";
import { getSession } from "@/lib/blink/session";
import { redirect } from "next/navigation";
import { getTodayStats } from "../stats/actions";

export default async function HomePage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  // The store-local "today" is resolved by blink-server; every role may see it
  // (cashiers get no profit figure).
  const todayStats = await getTodayStats();

  return (
    <AuthGuard>
      <MainLayout>
        <HomePageClient todayStats={todayStats ?? undefined} />
      </MainLayout>
    </AuthGuard>
  );
}
