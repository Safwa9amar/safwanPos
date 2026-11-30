import { forwardOwner, passthrough } from "@/lib/blink/backup-proxy";

export const dynamic = "force-dynamic";

export async function GET() {
  return passthrough(await forwardOwner("/pos/backup/summary"));
}
