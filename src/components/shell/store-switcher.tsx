"use client";

import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronsUpDown } from "lucide-react";

import { StoreAvatar } from "@/components/shell/store-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { switchStore } from "@/lib/blink/auth-actions";
import type { AuthUser } from "@/lib/blink/types/core";
import { clearLocalSession } from "@/lib/offline/session";

/**
 * Header chip showing the current store. With several stores it becomes a
 * switcher (`POST /pos/auth/switch-store`). Only the owner may switch.
 */
export function StoreSwitcher({ user }: { user: AuthUser }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  const chip = (
    <>
      <StoreAvatar logo={user.store.logo} name={user.store.name} className="h-7 w-7 rounded-lg" />
      <span className="hidden max-w-[10rem] truncate text-sm font-medium sm:block">
        {user.store.name}
      </span>
    </>
  );

  const canSwitch = user.posRole === "owner" && user.stores.length > 1;
  if (!canSwitch) {
    return <div className="flex items-center gap-2 px-1">{chip}</div>;
  }

  const onPick = (storeId: string) => {
    if (storeId === user.storeId) return;
    setBusyId(storeId);
    startTransition(async () => {
      const res = await switchStore(storeId);
      setBusyId(null);
      if (!res.ok) {
        toast({ variant: "destructive", title: t("user.storeSwitchFailed"), description: res.error });
        return;
      }
      void clearLocalSession();
      startNavigationProgress();
      router.replace("/pos");
      router.refresh();
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-auto gap-2 px-2 py-1" disabled={pending}>
          {chip}
          <ChevronsUpDown className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{t("user.switchStore")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.stores.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onClick={() => onPick(s.id)}
            className="flex items-center gap-2"
            disabled={busyId === s.id}
          >
            <StoreAvatar logo={s.logo} name={s.name} className="h-7 w-7 rounded-lg" />
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            {s.id === user.storeId && <Check className="h-4 w-4 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
