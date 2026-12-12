"use client";

import { useMemo, useState } from "react";
import { Loader2, PlusCircle, WifiOff } from "lucide-react";

import { loadStaff } from "@/lib/offline/settings-loaders";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Button } from "@/components/ui/button";
import { useSync } from "@/context/sync-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember } from "@/lib/blink/types/settings";
import { canUseOnlineOnly, connectivityGate } from "@/lib/offline/online-only-controls";
import { STAFF_SNAP_KEY, staffFromStored, type StoredStaff } from "@/lib/offline/staff-snapshot";
import { OwnerTillPinCard } from "./owner-till-pin-card";
import { StaffSheet } from "./staff-sheet";
import { StaffTable } from "./staff-table";

/**
 * The staff list comes from the `settings.users` snapshot (owner + manager). Adding or editing a person, setting a PIN,
 * switching someone off and deleting all need Blink (a PIN must never wait in a queue), so offline they are hidden and one note says why.
 */
export function StaffPageClient() {
  const { t } = useTranslation();
  const connectivity = useSync().state.connectivity;
  const online = canUseOnlineOnly(connectivity);
  // The "needs internet" note only when Blink really could not be reached (not during the first check).
  const offline = connectivityGate(connectivity) === "offline";
  const stored = useSnapshot<StoredStaff[]>(STAFF_SNAP_KEY, loadStaff, { minRole: "perm:staff_manage" });
  const staff = useMemo(() => (stored.data ? staffFromStored(stored.data) : null), [stored.data]);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);

  const openNew = () => {
    setEditing(null);
    setIsSheetOpen(true);
  };
  const openEdit = (member: StaffMember) => {
    setEditing(member);
    setIsSheetOpen(true);
  };
  const onSheetChange = (open: boolean) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditing(null);
      void stored.refresh(); // a person may just have been saved
    }
  };

  return (
    <div className="space-y-5 p-4 md:p-6">
      <SavedDataNote savedAt={stored.savedAt} fromCache={stored.fromCache} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-headline text-2xl font-extrabold">{t("staff.title")}</h1>
          <p className="text-muted-foreground">{t("staff.page.subtitle")}</p>
        </div>
        {online && (
          <Button onClick={openNew}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("staff.add")}
          </Button>
        )}
      </div>
      {offline && (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">
          <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{t("settings.users.offlineNote")}</span>
        </p>
      )}
      <OwnerTillPinCard />
      {staff ? (
        <>
          <p className="text-sm font-semibold text-muted-foreground">{t("staff.page.count", { count: staff.length })}</p>
          <StaffTable staff={staff} onEdit={openEdit} readOnly={!online} onChanged={() => void stored.refresh()} />
        </>
      ) : stored.loading ? (
        <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : stored.error ? (
        <p className="text-sm text-destructive">{stored.error}</p>
      ) : (
        <NotSavedYet onRetry={() => void stored.refresh()} />
      )}

      {online && <StaffSheet isOpen={isSheetOpen} onOpenChange={onSheetChange} member={editing} />}
    </div>
  );
}
