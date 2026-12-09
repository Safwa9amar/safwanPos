import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

/** The till's usage counters -> blink-server POST /pos/usage (counts only; the till ignores failures). */
export async function POST(req: Request) {
  return forwardSync("/pos/usage", { method: "POST", body: await req.text() }, req.headers.get("user-agent"));
}
