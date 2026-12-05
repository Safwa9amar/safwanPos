"use client";

import { useState } from "react";
import { Loader2, PenLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { KeepMine } from "@/lib/sync-issue-text";

/** Re-sends the owner's own value after a clash, then lets the list mark the item checked. */
export function KeepMineButton({ keep, onDone }: { keep: KeepMine; onDone: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const [busy, setBusy] = useState(false);

  const click = async () => {
    setBusy(true);
    const res = await writes.keepMine(keep);
    setBusy(false);
    if ("error" in res && res.error) {
      toast({ variant: "destructive", title: t("sync.review.failed"), description: res.error });
      return;
    }
    toast({ title: t("sync.review.mineKept") });
    onDone();
  };

  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={click}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenLine className="h-4 w-4" aria-hidden />}
      {t("sync.review.keepMine")}
    </Button>
  );
}
