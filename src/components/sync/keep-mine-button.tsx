"use client";

import { useState } from "react";
import { Loader2, PenLine } from "lucide-react";

import { keepMineReviewItem } from "@/app/settings/sync/review/actions";
import { Button } from "@/components/ui/button";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { KeepMine } from "@/lib/sync-issue-text";

/** Entities whose edits the server re-applies itself ("Keep mine" is a server call); the Stage 2 ones are re-queued here. */
export const SERVER_KEEP_MINE = new Set(["product", "supplier"]);

/**
 * Re-sends the owner's own value after a clash, then lets the list close the item. Products (and suppliers)
 * go through the server's keep-mine endpoint, which resolves the item itself (`resolved`); the Stage 2
 * entities are re-queued locally and the list resolves the item.
 */
export function KeepMineButton({ keep, issueId, onDone }: { keep: KeepMine; issueId: string; onDone: (resolved: boolean) => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const [busy, setBusy] = useState(false);

  const click = async () => {
    setBusy(true);
    const server = SERVER_KEEP_MINE.has(keep.entity);
    const res = server ? await keepMineReviewItem(issueId) : await writes.keepMine(keep);
    setBusy(false);
    if (server && !(res as { success: boolean }).success) {
      toast({ variant: "destructive", title: t("sync.review.failed"), description: (res as { error?: string }).error });
      return;
    }
    if ("error" in res && res.error) {
      toast({ variant: "destructive", title: t("sync.review.failed"), description: res.error });
      return;
    }
    toast({ title: t("sync.review.mineKept") });
    onDone(server);
  };

  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={click}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenLine className="h-4 w-4" aria-hidden />}
      {t("sync.review.keepMine")}
    </Button>
  );
}
