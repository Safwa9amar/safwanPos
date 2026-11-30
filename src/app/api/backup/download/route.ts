import { backupFileName, slugify } from "@/lib/backup";
import { forwardOwner, passthrough } from "@/lib/blink/backup-proxy";
import { getPosProfile } from "@/lib/blink/session";

export const dynamic = "force-dynamic";

/** Streams the owner's backup file (GET /pos/backup) as a download. */
export async function GET() {
  const res = await forwardOwner("/pos/backup");
  if (!res.ok) return passthrough(res);
  const name = (await getPosProfile())?.store.name ?? "store";
  const now = new Date();
  return passthrough(res, {
    "Content-Disposition": `attachment; filename="${backupFileName(name, now, true)}"`,
    "X-Backup-Store": slugify(name),
  });
}
