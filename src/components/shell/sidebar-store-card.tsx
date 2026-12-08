"use client";

import { startNavigationProgress } from "@/components/shell/navigation-progress";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Building2, Check, ChevronsUpDown, PlusCircle, Settings } from "lucide-react";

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
import { usePermission } from "@/hooks/use-permission";

/**
 * The store at the top of the sidebar: logo, name, a live open/closed dot (from
 * its hours, via GET /pos/nav) and the city. The owner always gets the store menu (like the
 * Blink app): the stores of the account to switch between, "create a store", all the stores and
 * this store's settings. A manager lands on the store page.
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

  // The owner's menu is always there, even with one store: it is also where a second store is created.
  const canSwitch = user.posRole === "owner";
  const stores = user.stores.length > 0 ? user.stores : [{ ...user.store, id: user.storeId }];
  const canManage = usePermission("online_manage");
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
          <DropdownMenuLabel>{t(stores.length > 1 ? "user.switchStore" : "sidebar.my_stores")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {stores.map((s) => {
            const usable = !s.status || s.status === "active";
            return (
              <DropdownMenuItem
                key={s.id}
                onClick={() => onPick(s.id)}
                disabled={busyId === s.id || (!usable && s.id !== user.storeId)}
                className="flex items-center gap-2"
              >
                <StoreAvatar logo={s.logo} name={s.name} className="h-7 w-7 rounded-lg" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.name}</span>
                  {!usable && <span className="block truncate text-xs text-muted-foreground">{t("stores.switcher.not_ready")}</span>}
                </span>
                {s.id === user.storeId && <Check className="h-4 w-4 shrink-0 text-primary" />}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/stores/new" className="flex items-center gap-2 font-semibold text-primary focus:text-primary">
              <PlusCircle className="h-4 w-4" /> {t("stores.create")}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/stores" className="flex items-center gap-2">
              <Building2 className="h-4 w-4" /> {t("sidebar.my_stores")}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/store" className="flex items-center gap-2">
              <Settings className="h-4 w-4" /> {t("sidebar.store_settings")}
            </Link>
          </DropdownMenuItem>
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
