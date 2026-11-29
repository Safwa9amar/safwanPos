import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { DashboardPageClient, type DashboardStoreInfo } from "@/components/dashboard/dashboard-page-client";
import { MainLayout } from "@/components/main-layout";
import { getStore } from "@/app/store/actions";
import { getPosSession } from "@/lib/blink/session";
import { DEFAULT_PERIOD, parsePeriod } from "@/lib/blink/types/dashboard";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { toStoreCard } from "@/lib/blink/types/stores";
import { todayHoursLabel } from "@/lib/store-hours";
import { getStoreDashboard } from "./actions";

// The app's store dashboard for the till's store (owner / manager).
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string | string[] }>;
}) {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/");

  const { period: raw } = await searchParams;
  const period = parsePeriod(Array.isArray(raw) ? raw[0] : (raw ?? DEFAULT_PERIOD));
  const [dash, storeRes] = await Promise.all([getStoreDashboard(period), getStore()]);

  let store: DashboardStoreInfo = { name: "", logo: null, address: "", rating: 0, reviewCount: 0, hoursToday: null, deliveryTime: null };
  if ("store" in storeRes) {
    const s = storeRes.store as unknown as ApiOwnedStore;
    const card = toStoreCard(s);
    store = {
      name: card.name,
      logo: card.logo,
      address: card.address,
      rating: card.rating,
      reviewCount: card.reviewCount,
      hoursToday: todayHoursLabel(s.hours),
      deliveryTime: s.delivery_time?.trim() || null,
    };
  }

  return (
    <AuthGuard>
      <MainLayout>
        <DashboardPageClient
          store={store}
          initialPeriod={period}
          initialData={"data" in dash ? dash.data : null}
          initialError={"error" in dash ? dash.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
