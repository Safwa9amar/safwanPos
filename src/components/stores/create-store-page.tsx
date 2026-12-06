"use client";

import { CreateStoreWizard } from "@/components/stores/create-store-wizard";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useTranslation } from "@/hooks/use-translation";

/**
 * Create a store: the page opens offline (its shell is cached) and says plainly that creating a store needs the internet.
 * The wizard stays mounted (a dropped connection must not wipe six steps of typing); its controls are disabled while offline.
 */
export function CreateStorePage() {
  const { t } = useTranslation();
  const online = useCanActOnline();
  const offline = useIsOffline(); // wording only; the controls stay disabled until Blink was reached
  return (
    <>
      {offline && (
        <div className="mx-auto w-full max-w-3xl p-4 md:p-6 md:pb-0">
          <OfflineNote title={t("storesArea.new.title" as never)} messageKey="storesArea.new.body" />
        </div>
      )}
      <fieldset disabled={!online} className="m-0 min-w-0 border-0 p-0">
        <CreateStoreWizard />
      </fieldset>
    </>
  );
}
