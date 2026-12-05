import type { OpsFailure } from "@/hooks/use-supplier-ops";

type T = (key: string, o?: Record<string, unknown>) => string;

/** What to tell the person when a supplier / purchase write was refused on this PC. */
export function failureText(t: T, f: Pick<OpsFailure, "code"> & { detail?: string }): string {
  if (f.code === "offline_blocked") return t("offline.blocked.error");
  return t(`suppliers.local.err.${f.code}`, { name: f.detail ?? "" });
}
