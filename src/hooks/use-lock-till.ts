"use client";

import { trackFeature } from "@/lib/usage";
import { useCallback, useTransition } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import { lockTill as lockTillOnServer } from "@/lib/blink/auth-actions";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { offlineLockNeedsWarning, ownerCanUnlockOffline } from "@/lib/offline/offline-unlock";

/**
 * "Lock till". Online: the server locks the session (as before). Offline: this PC goes to the PIN
 * screen by itself; staff unlock with their PIN, the owner with the owner till PIN (if one was set while online).
 */
export function useLockTill(): { lock: () => void; pending: boolean } {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { db, state } = useSync();
  const [pending, startTransition] = useTransition();

  const lock = useCallback(() => {
    trackFeature("till.lock");
    if (state.connectivity === "online") {
      setLocallyLocked(true);
      startTransition(() => lockTillOnServer());
      return;
    }
    void (async () => {
      const staff = db ? await db.staff.filter((s) => s.is_active && !!s.pin_verifier).count() : 0;
      const shop = db && user ? await db.settings.get(user.storeId) : undefined;
      // Nobody could unlock it: say so before locking the shop out of its own till.
      if (offlineLockNeedsWarning({ ownerVerifier: ownerCanUnlockOffline(shop), staffWithVerifier: staff, currentIsStaff: !!user?.staff })) {
        // window.confirm: the repo has no reusable confirm helper; a blocking native dialog also works with no network.
        if (!window.confirm(t("lock.offline_owner_warning"))) return;
      }
      setLocallyLocked(true);
      window.location.assign("/lock");
    })();
  }, [state.connectivity, db, user, t]);

  return { lock, pending };
}
