"use client";

import { Loader2 } from "lucide-react";

import { getReviewItems, type ReviewItem } from "@/app/settings/sync/review/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { ReviewList } from "@/components/sync/review-list";
import { ReviewLoadError } from "@/components/sync/review-load-error";
import { useSnapshot } from "@/hooks/use-snapshot";
import { SnapshotFetchError } from "@/lib/offline/snapshots";

/** The open review items (owner + manager) from the `sync.issues.open` snapshot: the saved list shows offline, never "Nothing to review" when it could not be loaded. */
export function ReviewPageClient() {
  const issues = useSnapshot<ReviewItem[]>(
    "sync.issues.open",
    async () => {
      const res = await getReviewItems();
      if (!res.items) throw new SnapshotFetchError(res.error ?? "failed");
      return res.items;
    },
    { minRole: "admin" }
  );

  if (issues.data) {
    return (
      <ReviewList
        items={issues.data}
        onChanged={() => void issues.refresh()}
        header={<SavedDataNote savedAt={issues.savedAt} fromCache={issues.fromCache} />}
      />
    );
  }
  if (issues.loading) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (issues.notSaved) return <NotSavedYet onRetry={() => void issues.refresh()} />;
  return <ReviewLoadError onRetry={() => issues.refresh()} />;
}
