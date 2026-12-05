import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PurchasesContainer } from "@/components/purchases/purchases-container";
import { getSession } from "@/lib/blink/session";

// The scan dialog (opened from here) runs the invoice read inside a server action (~5-15 s).
export const maxDuration = 60;

/** Thin page: no shop data on the server; the container reads this PC's copy. */
export default async function PurchasesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <PurchasesContainer />
      </MainLayout>
    </AuthGuard>
  );
}
