import { forwardOwner, passthrough } from "@/lib/blink/backup-proxy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return passthrough(await forwardOwner("/pos/backup/restore/preview", { method: "POST", body: await req.text() }));
}
