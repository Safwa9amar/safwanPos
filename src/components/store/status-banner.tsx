"use client";

import Link from "next/link";
import { useState } from "react";
import { Clock, Loader2, ShieldAlert } from "lucide-react";

import { resubmitStore } from "@/app/store/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { notifyStoreChanged } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * Review state of the store, like the app's store page: under review (with the earlier reason of a
 * resubmitted store), or rejected / taken offline with Blink's note and a Resubmit button.
 * An active store shows nothing.
 */
export function StatusBanner({
  store,
  onStore,
  onReload,
  editable,
}: {
  store: ApiMerchantStore;
  onStore: (s: ApiMerchantStore) => void;
  onReload: () => void;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(false);

  if (store.status === "active") return null;

  const note = store.review_note?.trim() || null;
  const underReview = store.status === "under_review";
  // Staff turned it off with a note -> fix and resubmit; no note = offline for another reason.
  const resubmittable = store.status === "inactive" && !!note;

  const onResubmit = async () => {
    setPending(true);
    const res = await resubmitStore();
    setPending(false);
    setConfirm(false);
    if ("error" in res) {
      const known = res.code && ["stale", "invalid_state", "owner_leaving"].includes(res.code);
      if (res.code === "stale") setStale(true);
      toast({
        variant: "destructive",
        title: tx("store.review.resubmit_failed_title"),
        description: known ? tx(`store.review.error_${res.code}`) : res.error,
      });
      return;
    }
    setStale(false);
    onStore(res.store);
    notifyStoreChanged();
    toast({
      title: tx("store.review.resubmit_success_title"),
      description: tx("store.review.resubmit_success_body", { store: store.name }),
    });
  };

  return (
    <div
      className={
        underReview
          ? "rounded-lg border border-warning/50 bg-warning/10 p-4"
          : "rounded-lg border border-destructive/40 bg-destructive/5 p-4"
      }
      role="status"
    >
      <div className="flex items-start gap-3">
        {underReview ? (
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
        ) : (
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-semibold">
            {underReview
              ? note
                ? tx("store.review.resubmitted_title")
                : tx("store.review.in_review_title")
              : tx("store.review.on_hold_title")}
          </p>
          <p className="text-sm text-muted-foreground">
            {underReview
              ? note
                ? tx("store.review.resubmitted_body")
                : tx("store.review.in_review_body")
              : resubmittable
                ? tx("store.review.on_hold_body")
                : tx("store.review.offline_body")}
          </p>
          {note && (
            <p className="text-sm">
              {underReview ? tx("store.review.previous_reason", { note }) : tx("store.review.blink_note", { note })}
            </p>
          )}
          {resubmittable && editable && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button asChild variant="outline" size="sm">
                <Link href="/store?tab=documents">{tx("store.review.fix_documents")}</Link>
              </Button>
              {stale ? (
                <Button size="sm" onClick={onReload}>
                  {tx("store.review.reload")}
                </Button>
              ) : (
                <Button size="sm" onClick={() => setConfirm(true)} disabled={pending}>
                  {pending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                  {tx("store.review.resubmit")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("store.review.resubmit_confirm_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tx("store.review.resubmit_confirm_body", { store: store.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("pos.cancelButton")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void onResubmit();
              }}
            >
              {tx("store.review.resubmit_confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
