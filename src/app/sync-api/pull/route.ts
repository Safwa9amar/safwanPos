import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cursor = new URL(req.url).searchParams.get("cursor");
  return forwardSync(`/pos/sync/pull${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
}
