import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { BlinkCashPageClient } from "@/components/blink-cash/blink-cash-page-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

import { getDues } from "./actions";

export default async function BlinkCashPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // Owner only (the server enforces it too).
  if (session.posRole !== "owner") redirect("/");

  const result = await getDues();

  return (
    <AuthGuard>
      <MainLayout>
        <BlinkCashPageClient result={result} />
      </MainLayout>
    </AuthGuard>
  );
}
