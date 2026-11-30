import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { WalletClient } from "@/components/flexy/wallet-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";
import { returnedPaymentId } from "@/lib/flexy-wallet";

import { getWalletOverview } from "./actions";

export default async function FlexyWalletPage({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  // Owner only (the middleware gates it too).
  if (session.posRole !== "owner") redirect("/flexy");

  const { payment } = await searchParams;
  const result = await getWalletOverview();
  // Switched off on the server: same as the Flexy page.
  if (!result.ok && result.code === "flexy_unavailable") redirect("/pos");

  return (
    <AuthGuard>
      <MainLayout>
        <WalletClient result={result} paymentId={returnedPaymentId(payment)} />
      </MainLayout>
    </AuthGuard>
  );
}
