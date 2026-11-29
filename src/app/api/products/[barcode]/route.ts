import { NextResponse } from 'next/server';

import { getSession } from '@/lib/auth';
import { blinkFetch, BlinkApiError } from '@/lib/blink/client';
import { toProduct, type ApiProduct } from '@/lib/blink/types/catalog';

/** Product by any of its barcodes, from the Blink store's catalog (blink-server). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ barcode: string }> }
) {
  const session = await getSession();
  if (!session) return new NextResponse('Unauthorized', { status: 401 });

  // Next 15: route params are a Promise and must be awaited.
  const { barcode } = await params;

  try {
    const { product } = await blinkFetch<{ product: ApiProduct }>(
      `/pos/catalog/products/barcode/${encodeURIComponent(barcode)}`
    );
    return NextResponse.json(toProduct(product, session.tenantId));
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 404) {
      return new NextResponse('Product not found', { status: 404 });
    }
    // blinkFetch redirects to /login on 401 (a redirect error): let Next handle it.
    if (error instanceof BlinkApiError) return new NextResponse(error.message, { status: error.status || 500 });
    throw error;
  }
}
