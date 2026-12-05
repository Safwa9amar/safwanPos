import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const from = new URL(req.url).searchParams;
  const q = new URLSearchParams();
  for (const key of ["cursor", "table", "after"]) {
    const v = from.get(key);
    if (v) q.set(key, v);
  }
  const qs = q.toString();
  return forwardSync(`/pos/sync/pull${qs ? `?${qs}` : ""}`);
}
