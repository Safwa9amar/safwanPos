"use client";

import { useTransition } from "react";
import { Lock } from "lucide-react";

import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { UserMenu } from "@/components/shell/user-menu";
import { NotificationsBell } from "@/components/store/notifications-bell";
import { RequiredActionsIndicator } from "@/components/store/required-actions-indicator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useTranslation } from "@/hooks/use-translation";
import { lockTill } from "@/lib/blink/auth-actions";
import type { AuthUser } from "@/lib/blink/types/core";
import { cn } from "@/lib/utils";

const initials = (name: string | null | undefined) =>
  (name ?? "U")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

/** Alerts, To do and language; then who is at the till, their role and "Lock till". */
export function SidebarFooter({ user, collapsed }: { user: AuthUser; collapsed: boolean }) {
  const { t } = useTranslation();
  const [pending, startTransition] = useTransition();

  const avatar = (
    <Avatar className="h-9 w-9 shrink-0">
      {user.avatar && !user.staff ? <AvatarImage src={user.avatar} alt="" /> : null}
      <AvatarFallback className="bg-accent text-xs font-bold text-primary">{initials(user.name)}</AvatarFallback>
    </Avatar>
  );

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-2 border-t pt-3">
        <NotificationsBell />
        <UserMenu
          user={user}
          side="right"
          trigger={
            <button type="button" className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {avatar}
            </button>
          }
        />
      </div>
    );
  }

  const isAdmin = user.posRole === "owner" || user.posRole === "manager";
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center gap-2">
        {isAdmin && <NotificationsBell variant="sidebar" />}
        {isAdmin && <RequiredActionsIndicator variant="sidebar" />}
        <div className={cn(!isAdmin && "flex-1")}>
          <LanguageSwitcher />
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-2xl bg-muted/60 p-2">
        <UserMenu
          user={user}
          side="top"
          trigger={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {avatar}
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-bold">{user.name ?? user.phone}</span>
                <span className="inline-block rounded-full bg-accent px-2 text-[11px] font-bold leading-5 text-primary">
                  {t(`sidebar.role.${user.posRole}` as never)}
                </span>
              </span>
            </button>
          }
        />
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => lockTill())}
          title={t("lock.lockTill")}
          aria-label={t("lock.lockTill")}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background transition hover:opacity-90 disabled:opacity-60"
        >
          <Lock className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
