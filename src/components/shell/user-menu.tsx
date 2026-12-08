"use client";

import { useCan } from "@/hooks/use-permission";
import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { useRouter } from "next/navigation";
import { Contact, FileText, Headset, LogOut, Lock, Settings, User, UserCog, WifiOff } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/auth-context";
import { useSupportChatPanel } from "@/context/support-chat-context";
import { useTranslation } from "@/hooks/use-translation";
import { useLockTill } from "@/hooks/use-lock-till";
import type { AuthUser } from "@/lib/blink/types/core";

function initials(name: string | null | undefined) {
  if (!name) return "U";
  return name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** "Lock till" shortcut shown next to the user menu. */
export function LockButton() {
  const { t } = useTranslation();
  const { lock, pending } = useLockTill();
  return (
    <Button
      variant="ghost"
      size="icon"
      disabled={pending}
      aria-label={t("lock.lockTill")}
      title={t("lock.lockTill")}
      onClick={lock}
    >
      <Lock className="h-[1.2rem] w-[1.2rem]" />
    </Button>
  );
}

export function UserMenu({
  user,
  trigger,
  side,
}: {
  user: AuthUser;
  /** Custom trigger (the sidebar's user card); the header avatar chip otherwise. */
  trigger?: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const router = useRouter();
  const { lock, pending } = useLockTill();
  const support = useSupportChatPanel();
  const { can: canDo, allows } = useCan();
  const go = (href: string) => {
    startNavigationProgress();
    router.push(href);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
        <Button variant="ghost" className="h-auto w-auto justify-start gap-2 rounded-full p-1">
          <Avatar className="h-8 w-8">
            {user.avatar && !user.staff ? <AvatarImage src={user.avatar} alt="" /> : null}
            <AvatarFallback className="bg-accent text-primary">{initials(user.name)}</AvatarFallback>
          </Avatar>
          <div className="hidden flex-col overflow-hidden text-start text-sm sm:flex">
            <span className="truncate font-medium">{user.name ?? user.phone}</span>
          </div>
          <Badge variant="secondary" className="hidden sm:inline-flex">
            {t(`roles.${user.posRole}` as never)}
          </Badge>
        </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="mt-2 w-60" align="end" side={side}>
        <DropdownMenuLabel className="font-normal">
          <p className="text-xs text-muted-foreground">{t("user.signedInAs")}</p>
          <p className="truncate font-medium">{user.name ?? user.phone}</p>
          {user.staff && (
            <p className="truncate text-xs text-muted-foreground">{user.ownerName}</p>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => go("/settings/profile")}>
          <User className="me-2 h-4 w-4" />
          <span>{t("user.profile")}</span>
        </DropdownMenuItem>
        {allows({ any: ["settings", "repairs"] }) && (
          <DropdownMenuItem onClick={() => go("/settings")}>
            <Settings className="me-2 h-4 w-4" />
            <span>{t("sidebar.settings")}</span>
          </DropdownMenuItem>
        )}
        {canDo("staff_manage") && (
          <DropdownMenuItem onClick={() => go("/settings/users")}>
            <Contact className="me-2 h-4 w-4" />
            <span>{t("sidebar.staff_accounts")}</span>
          </DropdownMenuItem>
        )}
        {canDo("settings") && (
          <>
            <DropdownMenuItem onClick={() => go("/settings/invoice")}>
              <FileText className="me-2 h-4 w-4" />
              <span>{t("user.invoiceSettings")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => go("/settings/offline")}>
              <WifiOff className="me-2 h-4 w-4" />
              <span>{t("user.offlineSettings")}</span>
            </DropdownMenuItem>
          </>
        )}
        {support && user.posRole === "owner" && (
          <DropdownMenuItem onClick={support.openPanel}>
            <Headset className="me-2 h-4 w-4" />
            <span>{t("support.open")}</span>
            {support.chat.unread && <span className="ms-auto h-2 w-2 rounded-full bg-destructive" aria-label={t("support.unread")} />}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={pending} onClick={lock}>
          <UserCog className="me-2 h-4 w-4" />
          <span>{t("lock.switchUser")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => logout()}>
          <LogOut className="me-2 h-4 w-4 rtl:rotate-180" />
          <span>{t("user.logout")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
