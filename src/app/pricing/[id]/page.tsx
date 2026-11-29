import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ProductPricingDetail } from "@/components/pricing/product-pricing-detail";
import { getPosSession } from "@/lib/blink/session";
import { listPricingProducts } from "../actions";

// One product's pricing: Blink's 3-tier view for library products, the price editor for manual ones.
export default async function PricingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const [{ id }, result] = await Promise.all([params, listPricingProducts()]);
  const product = "products" in result ? (result.products.find((p) => p.id === id) ?? null) : null;

  return (
    <AuthGuard>
      <MainLayout>
        <ProductPricingDetail
          productId={id}
          initialProduct={product}
          initialError={"error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
