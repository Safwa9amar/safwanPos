"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AlertCircle, Bell, ChevronRight, Clock, ListChecks, Smartphone, XCircle } from "lucide-react";

import { markAllNotificationsRead, markNotificationRead } from "@/app/store/actions";
import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { ageLabel } from "@/components/store/notifications-bell";
import { useActionCopy } from "@/components/store/required-action-card";
import { useNotifications, useRequiredActions } from "@/components/store/use-polled";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiNotification } from "@/lib/blink/types/store";
import { badgeLabel, notificationCopy, type NotificationLang } from "@/lib/store-notifications";
import { groupBySeverity, requiredActionTarget, type RequiredActionView } from "@/lib/store-required-actions";
import { cn } from "@/lib/utils";
import { useValueChange } from "@/hooks/use-value-change";
import { increased } from "@/lib/motion-math";
import { popEl, wiggleEl } from "@/lib/motion-fx";
import { usePermission } from "@/hooks/use-permission";

type Tab = "notifications" | "todo";
type Tx = (k: string, o?: Record<string, unknown>) => string;

const SEVERITY_DOT = { blocking: "bg-destructive", warning: "bg-warning", info: "bg-muted-foreground/50" } as const;
const STATUS_ICON = { todo: AlertCircle, in_review: Clock, rejected: XCircle } as const;
const PREVIEW = 8;

function TabButton({
  id,
  active,
  onSelect,
  label,
  count,
  tone,
}: {
  id: Tab;
  active: Tab;
  onSelect: (t: Tab) => void;
  label: string;
  count: number;
  tone: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className={cn(
        "flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors",
        active === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {label}
      {count > 0 && <span className={cn("rounded-full px-1.5 text-[11px] font-bold leading-5", tone)}>{badgeLabel(count)}</span>}
    </button>
  );
}

/**
 * The header's single bell: unread notifications + required actions ("To do") in one
 * badge, and a dropdown with both lists. A notification opens its own page
 * (/notifications/<id>); a to-do opens the screen that fixes it; "See all" opens the
 * full lists. Owner / manager only, like the merchant endpoints behind it.
 */
export function HeaderInbox() {
  const allowed = usePermission("online_manage");
  if (!allowed) return null;
  return <Inbox />;
}

function Inbox() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { language } = useLanguage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("notifications");

  const notif = useNotifications();
  const todos = useRequiredActions();
  const { copy } = useActionCopy();

  const unread = notif.data?.unread ?? 0;
  const list = notif.data?.notifications ?? [];
  const total = todos.data?.total ?? 0;
  const blocking = todos.data?.blocking ?? 0;
  const actions = groupBySeverity(todos.data?.actions ?? []).flatMap((g) => g.actions);
  const badge = unread + total;
  // The bell wiggles once when the unread count goes up (never on first load, never when it goes down).
  const bellRef = useRef<SVGSVGElement>(null);
  // `null` until the first poll has answered, so the count appearing after a page load is not an "increase".
  const unreadKnown = notif.data ? unread : null;
  useValueChange(unreadKnown, (prev, next) => {
    if (next !== null && increased(prev, next)) wiggleEl(bellRef.current);
  });
  const badgeRef = useRef<HTMLSpanElement>(null);
  useValueChange(todos.data || notif.data ? badge : null, (prev, next) => {
    if (next !== null && increased(prev, next)) popEl(badgeRef.current);
  });

  const go = (href: string) => {
    setOpen(false);
    startNavigationProgress();
    router.push(href);
  };

  const markLocally = (ids: Set<string> | "all") =>
    notif.setData((prev) => {
      if (!prev) return prev;
      let cleared = 0;
      const notifications = prev.notifications.map((n) => {
        if (!n.is_unread || !(ids === "all" || ids.has(n.id))) return n;
        cleared += 1;
        return { ...n, is_unread: false };
      });
      return { notifications, unread: ids === "all" ? 0 : Math.max(0, prev.unread - cleared) };
    });

  const openNotification = (n: ApiNotification) => {
    if (n.is_unread) {
      markLocally(new Set([n.id]));
      void markNotificationRead(n.id).then((r) => {
        if ("error" in r) void notif.refresh();
      });
    }
    go(`/notifications/${n.id}`);
  };

  const markAll = () => {
    markLocally("all");
    void markAllNotificationsRead().then((r) => {
      if ("error" in r) void notif.refresh();
    });
  };

  const openAction = (a: RequiredActionView) => {
    const target = requiredActionTarget(a);
    if (target && "href" in target) go(target.href);
  };

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (o) {
      // Land on whatever needs attention; refresh both lists when opening.
      setTab(unread === 0 && total > 0 ? "todo" : "notifications");
      void notif.refresh();
      void todos.refresh();
    }
  };


  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={tx("store.notif.unread_aria", { count: unread })}
        >
          <Bell ref={bellRef} className={cn("h-5 w-5 origin-top", badge > 0 && "text-primary")} />
          {badge > 0 && (
            <span
              ref={badgeRef}
              className={cn(
                "absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none",
                blocking > 0 ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground"
              )}
            >
              {badgeLabel(badge)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(92vw,400px)] overflow-hidden rounded-2xl p-0">
        <div className="border-b p-2">
          <div className="flex gap-1 rounded-full bg-muted p-1">
            <TabButton
              active={tab}
              onSelect={setTab}
              id="notifications"
              label={tx("store.notif.title")}
              count={unread}
              tone="bg-primary text-primary-foreground"
            />
            <TabButton
              active={tab}
              onSelect={setTab}
              id="todo"
              label={tx("sidebar.todo")}
              count={total}
              tone={blocking > 0 ? "bg-destructive text-destructive-foreground" : "bg-warning text-warning-foreground"}
            />
          </div>
        </div>

        {tab === "notifications" ? (
          <>
            <div className="max-h-[60vh] overflow-y-auto">
              {notif.loaded && !notif.data ? (
                <p className="empty-text p-6 text-center text-sm text-muted-foreground">{tx("store.notif.load_failed")}</p>
              ) : list.length === 0 ? (
                <p className="empty-text p-6 text-center text-sm text-muted-foreground">{tx("store.notif.empty")}</p>
              ) : (
                <ul className="divide-y">
                  {list.slice(0, PREVIEW).map((n) => {
                    const c = notificationCopy(n, language as NotificationLang);
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => openNotification(n)}
                          className={cn(
                            "flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/60",
                            n.is_unread && "bg-accent/40"
                          )}
                        >
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              n.is_unread ? "bg-primary" : "bg-transparent"
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate text-sm", n.is_unread ? "font-bold" : "font-medium")}>
                              {c.title}
                            </span>
                            <span className="line-clamp-2 text-xs text-muted-foreground">{c.description}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {ageLabel(n.created_at, language)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
              <Button variant="ghost" size="sm" disabled={unread === 0} onClick={markAll}>
                {tx("store.notif.mark_all_read")}
              </Button>
              <Button variant="ghost" size="sm" className="text-primary" onClick={() => go("/notifications")}>
                {tx("account.notif.see_all")}
                <ChevronRight className="ms-1 h-4 w-4 rtl:-scale-x-100" />
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="max-h-[60vh] overflow-y-auto">
              {todos.loaded && !todos.data ? (
                <p className="empty-text p-6 text-center text-sm text-muted-foreground">{tx("store.ra.load_failed")}</p>
              ) : actions.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-sm font-semibold">{tx("store.ra.all_set_title")}</p>
                  <p className="text-xs text-muted-foreground">{tx("store.ra.all_set_subtitle")}</p>
                </div>
              ) : (
                <ul className="divide-y">
                  {actions.map((a) => {
                    const c = copy(a);
                    const target = requiredActionTarget(a);
                    const inApp = !!target && "app" in target;
                    const StatusIcon = STATUS_ICON[a.status] ?? AlertCircle;
                    return (
                      <li key={a.id}>
                        <button
                          type="button"
                          onClick={() => openAction(a)}
                          disabled={!target || inApp}
                          className="flex w-full items-start gap-3 px-4 py-3 text-start transition-colors enabled:hover:bg-muted/60"
                        >
                          <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", SEVERITY_DOT[a.severity])} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-sm font-semibold">
                              <StatusIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate">{c.title}</span>
                            </span>
                            <span className="line-clamp-2 text-xs text-muted-foreground">{c.body}</span>
                            {inApp && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                <Smartphone className="h-3 w-3" />
                                {tx("store.ra.open_in_app")}
                              </span>
                            )}
                          </span>
                          {!inApp && target && (
                            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
              <span className="inline-flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
                <ListChecks className="h-3.5 w-3.5" />
                {blocking > 0
                  ? tx("store.ra.summary_blocking", { count: blocking })
                  : tx("store.ra.summary_ok")}
              </span>
              <Button variant="ghost" size="sm" className="text-primary" onClick={() => go("/store")}>
                {tx("sidebar.inbox_see_all_todo")}
                <ChevronRight className="ms-1 h-4 w-4 rtl:-scale-x-100" />
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
