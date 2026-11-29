import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { PaymentStatusClient } from "@/components/blink-cash/payment-status-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

export default async function PaymentStatusPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  const { id } = await params;

  return (
    <AuthGuard>
      <MainLayout>
        <PaymentStatusClient paymentId={id} />
      </MainLayout>
    </AuthGuard>
  );
}
