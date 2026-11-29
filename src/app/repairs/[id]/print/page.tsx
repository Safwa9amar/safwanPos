import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { RepairPrint } from "@/components/repairs/print/repair-print";
import { getSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getRepairJob } from "../../actions";

/**
 * The customer's claim ticket and the sticker that goes on the device, both
 * rendered without the app shell so they print cleanly.
 */
export default async function RepairPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const [{ id }, { type }] = await Promise.all([params, searchParams]);
  const [result, shop] = await Promise.all([
    getRepairJob(id),
    prisma.companyProfile.findUnique({
      where: { userId: session.tenantId },
      select: { name: true, address: true, phone: true, logoUrl: true, invoiceFooter: true },
    }),
  ]);

  return (
    <AuthGuard>
      {"error" in result ? (
        <div className="p-4">Error: {result.error}</div>
      ) : (
        <RepairPrint job={result.job} shop={shop} mode={type === "label" ? "label" : "ticket"} />
      )}
    </AuthGuard>
  );
}
