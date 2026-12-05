import { redirect } from "next/navigation";

import { getSuppliers } from "@/app/suppliers/actions";
import { AuthGuard } from "@/components/auth-guard";
import { InvoiceScanReview } from "@/components/invoice-scan/invoice-scan-review";
import { ScanErrorBanner } from "@/components/invoice-scan/scan-error";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";
import { isScanError } from "@/lib/blink/types/invoice-scan";
import { getInvoiceScan } from "../actions";

// Saving runs a SQL transaction after creating products (~15 s worst case).
export const maxDuration = 60;

export default async function InvoiceScanReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ supplier?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const { supplier } = await searchParams;
  const [scanRes, suppliersRes] = await Promise.all([getInvoiceScan(id), getSuppliers()]);

  if (isScanError(scanRes)) {
    return (
      <AuthGuard>
        <MainLayout>
          <div className="mx-auto max-w-xl p-6">
            <ScanErrorBanner code={scanRes.code} message={scanRes.error} />
          </div>
        </MainLayout>
      </AuthGuard>
    );
  }

  const suppliers = (suppliersRes.suppliers ?? []).map((s) => ({ id: s.id, name: s.name, phone: s.phone, balance: s.balance }));

  return (
    <AuthGuard>
      <MainLayout>
        <InvoiceScanReview scan={scanRes.scan} suppliers={suppliers} preselectSupplierId={supplier ?? null} />
      </MainLayout>
    </AuthGuard>
  );
}
