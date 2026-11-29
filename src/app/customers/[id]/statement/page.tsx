import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerStatement } from "@/components/debts/customer-statement";
import { getSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getCustomerById } from "../../actions";

/**
 * A printable account statement to hand or send to a customer. Rendered
 * without the app shell so it prints as a clean A4 page.
 */
export default async function CustomerStatementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const [{ customer, error }, profile] = await Promise.all([
    getCustomerById(id),
    prisma.companyProfile.findUnique({
      where: { userId: session.tenantId },
      select: { name: true, address: true, phone: true, email: true, logoUrl: true },
    }),
  ]);

  return (
    <AuthGuard>
      {error || !customer ? (
        <div className="p-4">Error: {error ?? "Customer not found."}</div>
      ) : (
        <CustomerStatement customer={customer} shop={profile} />
      )}
    </AuthGuard>
  );
}
