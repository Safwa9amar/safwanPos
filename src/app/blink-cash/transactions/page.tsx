import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { TransactionsClient } from "@/components/blink-cash/transactions-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

import { getDues } from "../actions";

export default async function TransactionsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const result = await getDues();

  return (
    <AuthGuard>
      <MainLayout>
        <TransactionsClient result={result} />
      </MainLayout>
    </AuthGuard>
  );
}
