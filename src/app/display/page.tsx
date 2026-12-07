import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerDisplay } from "@/components/display/customer-display";
import { getPosSession } from "@/lib/blink/session";

/**
 * /display: the customer-facing second screen. Thin page: no shop data is rendered on the server and it has no
 * sidebar or header (no MainLayout). It needs the same sign-in as the till, works for every role, and opens offline.
 * What it shows arrives from the till window over a BroadcastChannel.
 */
export default async function DisplayPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <CustomerDisplay />
    </AuthGuard>
  );
}
