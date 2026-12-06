import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ShortcutsSettingsClient } from "@/components/settings/shortcuts/shortcuts-settings-client";
import { getSession } from "@/lib/blink/session";

/** Thin page: the shortcuts live on this PC (localStorage), so there is nothing to load and the page opens offline. Every till role. */
export default async function ShortcutsSettingsPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <AuthGuard>
      <MainLayout>
        <ShortcutsSettingsClient />
      </MainLayout>
    </AuthGuard>
  );
}
