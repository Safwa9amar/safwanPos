import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { PayDuesClient } from "@/components/blink-cash/pay-dues-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

import { getDues, getManualMethods, getOnlineMethods } from "../actions";

export default async function PayDuesPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const { store } = await searchParams;
  const [dues, online, manual] = await Promise.all([
    getDues(),
    getOnlineMethods(),
    getManualMethods(),
  ]);

  return (
    <AuthGuard>
      <MainLayout>
        <PayDuesClient dues={dues} online={online} manual={manual} storeId={store ?? null} />
      </MainLayout>
    </AuthGuard>
  );
}
