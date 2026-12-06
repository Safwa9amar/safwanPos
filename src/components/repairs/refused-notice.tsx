"use client";

import { AlertTriangle } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { labelText } from "@/lib/offline/api-call";
import { repairRefusalKey } from "@/lib/offline/repairs-refusals";
import type { OutboxOp } from "@/lib/offline/types";

/**
 * What Blink refused about a ticket, in plain words. `ticket` = the ticket itself was refused when it reached Blink (made offline):
 * it was never saved there, so the page shows only this and takes no actions. Otherwise a list of refused changes on a saved ticket.
 * The sync centre (menu > Sync) has Dismiss / Try again for each.
 */
export function RefusedNotice({ ops, ticket = false, className }: { ops: OutboxOp[]; ticket?: boolean; className?: string }) {
  const { t } = useTranslation();
  const reason = (op: OutboxOp) => {
    const key = repairRefusalKey(op.code);
    return key ? t(key) : (op.error ?? "");
  };
  return (
    <div className={`space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm ${className ?? ""}`} role="alert">
      <p className="flex items-center gap-2 font-semibold text-destructive">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        {ticket ? t("repairs.offline.refusedTicketTitle") : t("repairs.offline.refusedTitle")}
      </p>
      {ticket && <p>{t("repairs.offline.refusedTicketBody")}</p>}
      <ul className="list-disc space-y-1 ps-5">
        {ops.map((op) => (
          <li key={op.opId}>
            {labelText(op.label, t as never, "")}
            {reason(op) ? ` - ${reason(op)}` : ""}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">{t("repairs.offline.refusedSync")}</p>
    </div>
  );
}
