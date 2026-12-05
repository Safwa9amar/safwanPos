import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return forwardSync("/pos/sync/heartbeat", { method: "POST", body: await req.text() }, req.headers.get("user-agent"));
}
