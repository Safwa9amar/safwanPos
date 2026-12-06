"use client";

import { Info, Loader2 } from "lucide-react";

import { getProfile } from "@/app/settings/profile/actions";
import { PinCard } from "@/components/account/pin-card";
import { ProfileForm } from "@/components/account/profile-form";

import { NeedsInternet } from "@/components/offline/needs-internet";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/auth-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiAuthUser } from "@/lib/blink/types/account";
import { PROFILE_SNAP_KEY } from "@/lib/offline/account-snapshots";
import { ensureOk } from "@/lib/offline/snapshots";

/**
 * The signed-in Blink merchant. The owner edits their profile and PIN here (the Blink app's
 * "My Profile"); a staff member only sees who they are. There is no password: the till signs in
 * with the merchant's phone + OTP.
 */
export function ProfilePageClient() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isOwner = user?.posRole === "owner";
  // Personal details (phone, address, bank RIB): owner only, deleted from this PC when someone else unlocks the till.
  const profile = useSnapshot<ApiAuthUser>(PROFILE_SNAP_KEY, async () => ensureOk(await getProfile()).user, { minRole: "owner", enabled: isOwner });

  if (isOwner) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
        <SavedDataNote savedAt={profile.savedAt} fromCache={profile.fromCache} />
        {profile.data ? (
          <ProfileForm initialUser={profile.data} onSaved={() => void profile.refresh()} />
        ) : profile.loading ? (
          <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
        ) : profile.error ? (
          <Alert variant="destructive">
            <Info className="h-4 w-4" />
            <AlertDescription>{profile.error || t("account.profile.load_failed")}</AlertDescription>
          </Alert>
        ) : (
          <NotSavedYet onRetry={() => void profile.refresh()} />
        )}
        {/* The PIN is checked and stored by Blink: it is never kept on this PC or queued. */}
        <NeedsInternet title={t("settings.profile.pinOfflineTitle")} body={t("settings.profile.pinOfflineBody")}>
          <PinCard />
        </NeedsInternet>
      </div>
    );
  }

  // `user.name` is the unlocked staff member when there is one; the merchant is `ownerName`.
  const merchantName = user?.ownerName ?? user?.name ?? "";

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t("settings.profile.title")}</CardTitle>
          <CardDescription>{t("settings.profile.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>{t("account.profile.staff_read_only")}</AlertDescription>
          </Alert>
          <div className="grid gap-4 max-w-sm">
            <div className="space-y-2">
              <Label htmlFor="merchant-name">{t("settings.profile.name")}</Label>
              <Input id="merchant-name" value={merchantName} readOnly disabled />
            </div>
            <div className="space-y-2">
              <Label htmlFor="merchant-phone">{t("settings.profile.phone")}</Label>
              <Input id="merchant-phone" value={user?.phone ?? ""} readOnly disabled dir="ltr" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="merchant-store">{t("settings.profile.store")}</Label>
              <Input id="merchant-store" value={user?.store?.name ?? ""} readOnly disabled />
            </div>
            {user?.staff && (
              <div className="space-y-2">
                <Label htmlFor="merchant-staff">{t("settings.profile.unlockedAs")}</Label>
                <Input
                  id="merchant-staff"
                  value={`${user.staff.name} (${t(`staff.roles.${user.staff.role}` as any)})`}
                  readOnly
                  disabled
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
