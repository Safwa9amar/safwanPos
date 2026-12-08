"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BellOff, CheckCheck, Loader2, RefreshCw } from "lucide-react";

import { listNotificationPage, type NotificationPage } from "@/app/notifications/actions";
import { loadNotificationsPage1 } from "@/lib/offline/settings-loaders";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useNotificationReads } from "@/hooks/use-notification-reads";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { NOTIFICATIONS_LIST_KEY, notificationKey } from "@/lib/offline/notification-reads";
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

/**
 * The merchant's notifications (the app's list): tabs, day groups, mark read / all read, and a detail per kind.
 * Reference conversion (list page): page 1 comes from the `notifications.list` snapshot (so it opens offline, and every
 * notification is prefetched as a `notifications.item.<id>` snapshot so its detail opens offline too); "load more" is online only.
 */
export function NotificationsPageClient() {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const router = useRouter();
  const { user } = useAuth();
  const isOwner = user?.posRole === "owner";
  const lang = (["en", "fr", "ar"].includes(language) ? language : "en") as NotificationLang;
  const { markRead, markAllRead } = useNotificationReads();

  const snap = useSnapshot<NotificationPage>(NOTIFICATIONS_LIST_KEY, loadNotificationsPage1, {
    minRole: "perm:online_manage",
    // The list rows are complete notifications: store each as its own detail snapshot, no extra requests.
    prefetch: (page) => page.notifications.map((n) => ({ key: notificationKey(n.id), data: n })),
  });
  const first = snap.data;

  // Pages after the first are fetched on demand, online only, and kept in this screen's state (not stored).
  const [more, setMore] = useState<{ items: ApiNotification[]; page: number; hasMore: boolean } | null>(null);
  const [readExtra, setReadExtra] = useState<Set<string> | "all">(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"reload" | "more" | null>(null);
  const [tab, setTab] = useState<NotificationTab>("all");

  const list = useMemo<ApiNotification[] | null>(() => {
    if (!first) return null;
    const seen = new Set(first.notifications.map((n) => n.id));
    const extra = (more?.items ?? []).filter((n) => !seen.has(n.id)).map((n) => (readExtra === "all" || readExtra.has(n.id) ? { ...n, is_unread: false } : n));
    return [...first.notifications, ...extra];
  }, [first, more, readExtra]);
  const unread = first?.unread ?? 0;
  const page = more?.page ?? first?.page ?? 1;
  const hasMore = more?.hasMore ?? first?.hasMore ?? false;

  const reload = async () => {
    setBusy("reload");
    setMore(null);
    setReadExtra(new Set());
    await snap.refresh();
    setBusy(null);
  };

  const loadMore = async () => {
    setBusy("more");
    try {
      const res = await listNotificationPage(page + 1);
      if ("error" in res) setError(res.error);
      else {
        setError(null);
        setMore((m) => ({ items: [...(m?.items ?? []), ...res.notifications], page: res.page, hasMore: res.hasMore }));
      }
    } catch {
      setError(tx("offline.needsInternet.title"));
    }
    setBusy(null);
  };

  const onRead = (n: ApiNotification) => {
    if (!n.is_unread) return;
    // Pages after the first are not in the snapshot: mark them here too.
    setReadExtra((r) => (r === "all" ? r : new Set([...r, n.id])));
    void markRead(n.id).then((ok) => {
      if (!ok) void reload();
    });
  };

  const onReadAll = async () => {
    setReadExtra("all");
    if (!(await markAllRead())) void reload();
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

      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />

      {snap.loading ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        </div>
      ) : !list && !snap.error ? (
        <NotSavedYet onRetry={() => void reload()} />
      ) : !list ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border p-10 text-center">
          <p className="text-sm text-muted-foreground">{snap.error ?? tx("store.notif.load_failed")}</p>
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
            <div className="empty-state flex flex-col items-center gap-2 rounded-2xl border border-dashed py-14 text-center text-muted-foreground">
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

          {error && <p className="text-center text-sm text-muted-foreground">{error}</p>}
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
