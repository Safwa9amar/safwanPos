import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerStatementContainer } from "@/components/customers/customer-statement-container";
import { getSession } from "@/lib/blink/session";

/**
 * A printable account statement to hand or send to a customer. Rendered without the app shell so it
 * prints as a clean A4 page. Thin page: the statement is built on this PC from the local copy.
 */
export default async function CustomerStatementPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <CustomerStatementContainer />
    </AuthGuard>
  );
}
