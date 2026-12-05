"use client";

import { startNavigationProgress } from "@/components/shell/navigation-progress";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronsUpDown } from "lucide-react";

import { StoreAvatar } from "@/components/shell/store-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import { switchStore } from "@/lib/blink/auth-actions";
import type { AuthUser } from "@/lib/blink/types/core";
import type { NavStatus } from "@/lib/blink/types/nav";
import { cn } from "@/lib/utils";
import { clearLocalSession } from "@/lib/offline/session";

/**
 * The store at the top of the sidebar: logo, name, a live open/closed dot (from
 * its hours, via GET /pos/nav) and the city. Owners with several stores get the
 * switcher; owners/managers otherwise land on the store page.
 */
export function SidebarStoreCard({
  user,
  status,
  collapsed,
}: {
  user: AuthUser;
  status: NavStatus | null;
  collapsed: boolean;
}) {
  const { t } = useTranslation();
  const { dir } = useLanguage();
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  const canSwitch = user.posRole === "owner" && user.stores.length > 1;
  const canManage = user.posRole === "owner" || user.posRole === "manager";
  const open = status?.store.open;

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

  const card = collapsed ? (
    <span
      className="block rounded-2xl p-0.5 ring-2 ring-primary/25 transition hover:ring-primary/50"
      title={user.store.name}
    >
      <StoreAvatar logo={user.store.logo} name={user.store.name} className="h-10 w-10 rounded-xl border-0" />
    </span>
  ) : (
    <span className="flex w-full items-center gap-2.5 rounded-2xl border border-primary/20 bg-gradient-to-br from-accent to-primary/10 p-2.5 text-start transition hover:border-primary/40">
      <StoreAvatar
        logo={user.store.logo}
        name={user.store.name}
        className="h-10 w-10 rounded-xl border-0 bg-card shadow-[0_2px_6px_hsl(var(--primary)/0.18)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold leading-tight">{user.store.name}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {status && (
            <span
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                open ? "bg-success shadow-[0_0_0_3px_hsl(var(--success)/0.18)]" : "bg-muted-foreground/40"
              )}
            />
          )}
          <span className="truncate">
            {status ? t(open ? "sidebar.open_now" : "sidebar.closed_now") : ""}
            {status?.store.city ? ` · ${status.store.city}` : ""}
          </span>
        </span>
      </span>
      {canSwitch && <ChevronsUpDown className="h-4 w-4 shrink-0 text-primary" />}
    </span>
  );

  if (canSwitch) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={pending}>
          <button type="button" className="w-full rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {card}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={collapsed ? (dir === "rtl" ? "left" : "right") : "bottom"} className="w-64">
          <DropdownMenuLabel>{t("user.switchStore")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {user.stores.map((s) => (
            <DropdownMenuItem
              key={s.id}
              onClick={() => onPick(s.id)}
              disabled={busyId === s.id}
              className="flex items-center gap-2"
            >
              <StoreAvatar logo={s.logo} name={s.name} className="h-7 w-7 rounded-lg" />
              <span className="flex-1 truncate">{s.name}</span>
              {s.id === user.storeId && <Check className="h-4 w-4 text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  if (canManage) {
    return (
      <Link href="/store" className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {card}
      </Link>
    );
  }
  return <div>{card}</div>;
}
