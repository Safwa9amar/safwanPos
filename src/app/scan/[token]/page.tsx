import type { Metadata } from "next";

import { PhoneUpload } from "@/components/invoice-scan/phone-upload";
import { getPhoneLink } from "./actions";

// The upload runs the whole read pipeline (~5-15 s) inside the server action.
export const maxDuration = 60;

export const metadata: Metadata = { title: "Send invoice", robots: { index: false, follow: false } };

/** Public page a phone opens from the POS QR code. No POS session: the link token is the credential. */
export default async function PhoneScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = await getPhoneLink(token);
  const info = "info" in res ? res.info : { valid: false, store_name: null, expires_at: null };
  return <PhoneUpload token={token} storeName={info.store_name} valid={info.valid} />;
}
