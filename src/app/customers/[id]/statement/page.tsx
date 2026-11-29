import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerStatement } from "@/components/debts/customer-statement";
import { getSession } from "@/lib/blink/session";
import { getCustomerById, getCustomerStatement } from "../../actions";

/**
 * A printable account statement to hand or send to a customer. Rendered
 * without the app shell so it prints as a clean A4 page. `?from=YYYY-MM-DD&to=…`
 * narrows it to a date range.
 */
export default async function CustomerStatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const { from, to } = await searchParams;
  const [{ customer, error }, { statement, error: statementError }] = await Promise.all([
    getCustomerById(id),
    getCustomerStatement(id, { from, to }),
  ]);

  return (
    <AuthGuard>
      {error || statementError || !customer || !statement ? (
        <div className="p-4">Error: {error ?? statementError ?? "Customer not found."}</div>
      ) : (
        <CustomerStatement customer={customer} statement={statement} from={from ?? ""} to={to ?? ""} />
      )}
    </AuthGuard>
  );
}
