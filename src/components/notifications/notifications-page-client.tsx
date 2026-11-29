"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BellOff, CheckCheck, Loader2, RefreshCw } from "lucide-react";

import { listNotificationPage, type NotificationPage } from "@/app/notifications/actions";
import { markAllNotificationsRead, markNotificationRead } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiNotification } from "@/lib/blink/types/store";
import {
  NOTIFICATION_TABS,
  groupByBucket,
  matchesTab,
  notificationDirectHref,
  unreadByTab,
  type NotificationTab,
} from "@/lib/notifications-page";
import { badgeLabel, notificationCopy, type NotificationLang } from "@/lib/store-notifications";
import { cn } from "@/lib/utils";
import { ageLabel } from "./age-label";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The merchant's notifications (the app's list): tabs, day groups, mark read / all read, and a detail per kind. */
export function NotificationsPageClient({
  initial,
  initialError,
}: {
  initial: NotificationPage | null;
  initialError: string | null;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const router = useRouter();
  const { user } = useAuth();
  const isOwner = user?.posRole === "owner";
  const lang = (["en", "fr", "ar"].includes(language) ? language : "en") as NotificationLang;

  const [list, setList] = useState<ApiNotification[] | null>(initial?.notifications ?? null);
  const [unread, setUnread] = useState(initial?.unread ?? 0);
  const [page, setPage] = useState(initial?.page ?? 1);
  const [hasMore, setHasMore] = useState(initial?.hasMore ?? false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState<"reload" | "more" | null>(null);
  const [tab, setTab] = useState<NotificationTab>("all");

  const apply = (res: NotificationPage, append: boolean) => {
    setList((prev) => (append && prev ? [...prev, ...res.notifications.filter((n) => !prev.some((p) => p.id === n.id))] : res.notifications));
    setUnread(res.unread);
    setPage(res.page);
    setHasMore(res.hasMore);
  };

  const reload = async () => {
    setBusy("reload");
    const res = await listNotificationPage(1);
    setBusy(null);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setError(null);
    apply(res, false);
  };

  const loadMore = async () => {
    setBusy("more");
    const res = await listNotificationPage(page + 1);
    setBusy(null);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    apply(res, true);
  };

  const markLocally = (ids: Set<string> | "all") => {
    setList((prev) =>
      prev ? prev.map((n) => (n.is_unread && (ids === "all" || ids.has(n.id)) ? { ...n, is_unread: false } : n)) : prev
    );
    // The server count covers more than the loaded pages: "all" zeroes it, one item just lowers it.
    setUnread((u) => (ids === "all" ? 0 : Math.max(0, u - ids.size)));
  };

  const onRead = (n: ApiNotification) => {
    if (!n.is_unread) return;
    markLocally(new Set([n.id]));
    void markNotificationRead(n.id).then((r) => {
      if ("error" in r) void reload();
    });
  };

  const onReadAll = async () => {
    markLocally("all");
    const r = await markAllNotificationsRead();
    if ("error" in r) void reload();
  };

  const onOpen = (n: ApiNotification) => {
    onRead(n);
    // Staff decisions and dues reminders open the screen they are about; everything else its detail.
    router.push(notificationDirectHref(n, isOwner) ?? `/notifications/${n.id}`);
  };

  const counts = useMemo(() => unreadByTab(list ?? []), [list]);
  const groups = useMemo(() => groupByBucket((list ?? []).filter((n) => matchesTab(n, tab))), [list, tab]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{tx("account.notif.title")}</h1>
          <p className="text-sm text-muted-foreground">{tx("account.notif.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" onClick={() => void reload()} disabled={busy !== null} aria-label={tx("account.notif.refresh")}>
            <RefreshCw className={cn(busy === "reload" && "animate-spin")} />
          </Button>
          <Button variant="outline" onClick={() => void onReadAll()} disabled={unread === 0}>
            <CheckCheck />
            {tx("account.notif.mark_all_read")}
          </Button>
        </div>
      </div>

      {!list ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border p-10 text-center">
          <p className="text-sm text-muted-foreground">{error ?? tx("store.notif.load_failed")}</p>
          <Button variant="outline" onClick={() => void reload()} disabled={busy !== null}>
            {busy === "reload" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {tx("account.notif.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
            {NOTIFICATION_TABS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                  tab === k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"
                )}
              >
                {tx(`account.notif.tabs.${k}`)}
                {counts[k] > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] font-bold leading-4",
                      tab === k ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"
                    )}
                  >
                    {badgeLabel(counts[k])}
                  </span>
                )}
              </button>
            ))}
          </div>

          {groups.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-14 text-center text-muted-foreground">
              <BellOff className="h-8 w-8" aria-hidden />
              <p className="font-medium text-foreground">
                {tab === "efficiency" ? tx("account.notif.efficiency_empty_title") : tx("store.notif.empty")}
              </p>
              {tab === "efficiency" && <p className="max-w-xs text-sm">{tx("account.notif.efficiency_empty_desc")}</p>}
            </div>
          ) : (
            groups.map(({ bucket, items }) => (
              <section key={bucket} className="space-y-2">
                <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{tx(`account.notif.dates.${bucket}`)}</h2>
                <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
                  {items.map((n) => {
                    const { title, description } = notificationCopy(n, lang);
                    return (
                      <li key={n.id} className={cn(n.is_unread && "bg-primary/5")}>
                        <div className="flex gap-3 p-4">
                          <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.is_unread ? "bg-primary" : "bg-transparent")} aria-hidden />
                          <button
                            type="button"
                            onClick={() => onOpen(n)}
                            className="min-w-0 flex-1 space-y-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="flex items-baseline justify-between gap-2">
                              <span className={cn("text-sm", n.is_unread ? "font-semibold" : "font-medium")}>{title}</span>
                              <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={n.created_at}>
                                {ageLabel(n.created_at, language)}
                              </time>
                            </span>
                            <span className="line-clamp-2 block text-sm text-muted-foreground">{description}</span>
                          </button>
                          <div className="flex shrink-0 flex-col items-end justify-between gap-1">
                            <Link href={`/notifications/${n.id}`} onClick={() => onRead(n)} className="text-xs font-semibold text-primary hover:underline">
                              {tx("account.notif.view_details")}
                            </Link>
                            {n.is_unread && (
                              <button type="button" onClick={() => onRead(n)} className="text-xs text-muted-foreground hover:text-foreground">
                                {tx("account.notif.mark_read")}
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}

          {hasMore && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => void loadMore()} disabled={busy !== null}>
                {busy === "more" && <Loader2 className="animate-spin" />}
                {tx("account.notif.load_more")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
