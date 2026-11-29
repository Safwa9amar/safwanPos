"use client";

import { Info } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";

/**
 * The signed-in Blink merchant (read-only). Name, phone and the store itself live in the Blink app;
 * there is no password here — the till signs in with the merchant's phone + OTP.
 */
export function ProfilePageClient() {
  const { t } = useTranslation();
  const { user } = useAuth();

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
            <AlertDescription>{t("settings.profile.editInBlinkApp")}</AlertDescription>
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
