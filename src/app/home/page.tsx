
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { HomePageClient } from "@/components/home/home-page-client";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getStatsData } from "../stats/actions";
import { startOfDay, endOfDay } from "date-fns";

export default async function HomePage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const now = new Date();
  const todayRange = { from: startOfDay(now), to: endOfDay(now) };
  const todayStats = await getStatsData(todayRange);

  return (
    <AuthGuard>
      <MainLayout>
        <HomePageClient todayStats={todayStats} />
      </MainLayout>
    </AuthGuard>
  );
}
