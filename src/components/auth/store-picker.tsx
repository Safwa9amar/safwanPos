"use client";

import { Loader2 } from "lucide-react";

import { StoreAvatar } from "@/components/shell/store-avatar";
import { Badge } from "@/components/ui/badge";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { PosStoreDto } from "@/lib/blink/types/core";

/** "Choose your store" list, shared by the login and the OAuth callback. */
export function StorePicker({
  stores,
  busy,
  error,
  onPick,
}: {
  stores: PosStoreDto[];
  busy: boolean;
  /** A `login.errors.*` key. */
  error: string | null;
  onPick: (storeId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <CardHeader>
        <CardTitle className="text-2xl">{t("login.pickStoreTitle")}</CardTitle>
        <CardDescription>{t("login.pickStoreDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {stores.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={busy || (!!s.status && s.status !== "active")}
            onClick={() => onPick(s.id)}
            className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <StoreAvatar logo={s.logo} name={s.name} className="h-11 w-11" />
            <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
            {s.status && (
              <Badge variant="secondary">
                {t(`login.status.${s.status}` as never, { defaultValue: s.status })}
              </Badge>
            )}
          </button>
        ))}
        {busy && (
          <p className="flex items-center gap-2 pt-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("login.openingStore")}
          </p>
        )}
        {error && (
          <p className="pt-2 text-sm text-destructive" role="alert">
            {t(`login.errors.${error}` as never)}
          </p>
        )}
      </CardContent>
    </>
  );
}
