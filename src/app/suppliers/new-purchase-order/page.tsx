
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { getSuppliers, getProductOptions } from "../actions";
import { NewPurchaseOrderClient } from "@/components/suppliers/new-purchase-order-client";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/blink/session";

export default async function NewPurchaseOrderPage() {
    const session = await getSession();
    if (!session) {
        redirect('/login');
    }

    const [suppliersRes, productsRes] = await Promise.all([
        getSuppliers(),
        getProductOptions()
    ]);

    const error = suppliersRes.error || productsRes.error;

    if (error) {
        return (
            <AuthGuard>
                <MainLayout>
                    <div className="p-4">Error loading data: {error}</div>
                </MainLayout>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <MainLayout>
                <NewPurchaseOrderClient 
                    suppliers={suppliersRes.suppliers || []} 
                    products={productsRes.products || []} 
                />
            </MainLayout>
        </AuthGuard>
    );
}
