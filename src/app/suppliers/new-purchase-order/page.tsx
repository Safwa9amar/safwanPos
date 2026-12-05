import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getSuppliers } from "../actions";
import { PurchaseOrderScreen } from "@/components/purchase-order/purchase-order-screen";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

// The invoice-scan dialog (opened from this screen) reads the invoice inside a server action (~5-15 s).
export const maxDuration = 60;

export default async function NewPurchaseOrderPage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
    const session = await getSession();
    if (!session) {
        redirect('/login');
    }

    const { supplier } = await searchParams;
    const suppliersRes = await getSuppliers();

    if (suppliersRes.error) {
        return (
            <AuthGuard>
                <MainLayout>
                    <div className="p-4">{suppliersRes.error}</div>
                </MainLayout>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <MainLayout>
                <PurchaseOrderScreen initialSuppliers={suppliersRes.suppliers || []} initialSupplierId={supplier} />
            </MainLayout>
        </AuthGuard>
    );
}
