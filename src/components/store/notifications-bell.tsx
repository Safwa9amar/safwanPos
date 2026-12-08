"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, BellOff, Smartphone } from "lucide-react";

import { markAllNotificationsRead, markNotificationRead } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiNotification } from "@/lib/blink/types/store";
import { toLocaleTag } from "@/lib/money";
import {
  badgeLabel,
  notificationCopy,
  notificationTarget,
  relativeAge,
} from "@/lib/store-notifications";
import { cn } from "@/lib/utils";
import { useNotifications } from "./use-polled";
import { usePermission } from "@/hooks/use-permission";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Header bell: unread count (polled every minute) + a sheet with the merchant's notifications. */
/** `variant="sidebar"`: a labelled footer button for the sidebar instead of the header icon. */
export function NotificationsBell({ variant = "icon" }: { variant?: "icon" | "sidebar" }) {
  const allowed = usePermission("online_manage");
  if (!allowed) return null;
  return <Bell_ variant={variant} />;
}

export function ageLabel(iso: string, lang: string): string {
  const age = relativeAge(iso);
  const tag = toLocaleTag(lang);
  if (!age) return new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short" });
  const rtf = new Intl.RelativeTimeFormat(tag, { numeric: "auto", style: "short" });
  if (age.unit === "now") return rtf.format(0, "second");
  const unit = age.unit === "m" ? "minute" : age.unit === "h" ? "hour" : "day";
  return rtf.format(-age.value, unit);
}

function Bell_({ variant }: { variant: "icon" | "sidebar" }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { language, dir } = useLanguage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data, loaded, refresh, setData } = useNotifications();

  const unread = data?.unread ?? 0;
  const list = data?.notifications ?? [];

  const markLocally = (ids: Set<string> | "all") =>
    setData((prev) => {
      if (!prev) return prev;
      let cleared = 0;
      const notifications = prev.notifications.map((n) => {
        if (!n.is_unread || !(ids === "all" || ids.has(n.id))) return n;
        cleared += 1;
        return { ...n, is_unread: false };
      });
      // The server count covers more than the 20 shown: "all" zeroes it, one item just lowers it.
      return { notifications, unread: ids === "all" ? 0 : Math.max(0, prev.unread - cleared) };
    });

  const onItem = async (n: ApiNotification) => {
    const target = notificationTarget(n);
    if (n.is_unread) {
      markLocally(new Set([n.id]));
      void markNotificationRead(n.id).then((r) => {
        if ("error" in r) void refresh();
      });
    }
    if (target && "href" in target) {
      setOpen(false);
      router.push(target.href);
    }
  };

  const onReadAll = async () => {
    markLocally("all");
    const r = await markAllNotificationsRead();
    if ("error" in r) void refresh();
  };

  const onOpen = () => {
    setOpen(true);
    void refresh();
  };

  return (
    <>
      {variant === "sidebar" ? (
        <button type="button" onClick={onOpen} className={"relative flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-card px-2 py-2 text-xs font-semibold text-foreground/80 transition-colors hover:bg-muted"} aria-label={tx("store.notif.unread_aria", { count: unread })}>
          <Bell className="h-4 w-4" />
          {tx("sidebar.alerts")}
          {unread > 0 && <span className={cn("absolute -end-1.5 -top-1.5 rounded-full border-2 border-card px-1.5 text-[10px] font-bold leading-4", "bg-primary text-primary-foreground")}>{badgeLabel(unread)}</span>}
        </button>
      ) : (
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        onClick={onOpen}
        aria-label={tx("store.notif.unread_aria", { count: unread })}
      >
        <Bell className={cn("h-5 w-5", unread > 0 && "text-primary")} />
        {unread > 0 && (
          <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground">
            {badgeLabel(unread)}
          </span>
        )}
      </Button>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="end" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="space-y-1 border-b p-4 text-start">
            <div className="flex items-center justify-between gap-2 pe-8">
              <SheetTitle>{tx("store.notif.title")}</SheetTitle>
              {unread > 0 && (
                <Button variant="ghost" size="sm" onClick={onReadAll} className="h-7 px-2 text-xs">
                  {tx("store.notif.mark_all_read")}
                </Button>
              )}
            </div>
            <SheetDescription className="sr-only">{tx("store.notif.title")}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto">
            {!loaded ? (
              <div className="space-y-3 p-4" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-md bg-muted" />
                ))}
              </div>
            ) : data === null ? (
              <p className="empty-text p-6 text-center text-sm text-muted-foreground">{tx("store.notif.load_failed")}</p>
            ) : list.length === 0 ? (
              <div className="empty-state flex flex-col items-center gap-2 py-14 text-center text-muted-foreground">
                <BellOff className="h-8 w-8" aria-hidden />
                <p className="text-sm">{tx("store.notif.empty")}</p>
              </div>
            ) : (
              <ul className="divide-y">
                {list.map((n) => {
                  const { title, description } = notificationCopy(n, language);
                  const target = notificationTarget(n);
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => void onItem(n)}
                        className={cn(
                          "flex w-full gap-3 p-4 text-start transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
                          n.is_unread && "bg-primary/5"
                        )}
                      >
                        <span
                          className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.is_unread ? "bg-primary" : "bg-transparent")}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={cn("text-sm", n.is_unread ? "font-semibold" : "font-medium")}>{title}</span>
                            <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={n.created_at}>
                              {ageLabel(n.created_at, language)}
                            </time>
                          </span>
                          <span className="line-clamp-3 block text-sm text-muted-foreground">{description}</span>
                          {target && "app" in target && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <Smartphone className="h-3 w-3" aria-hidden />
                              {tx("store.notif.open_in_app")}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="border-t p-3">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="flex h-10 items-center justify-center rounded-full text-sm font-semibold text-primary transition-colors hover:bg-accent"
            >
              {tx("account.notif.see_all")}
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
