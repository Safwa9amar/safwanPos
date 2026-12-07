"use client";

import { useMemo, useState, useTransition } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { useDeepLink } from "@/hooks/use-deep-link";
import { Plus, Search } from "lucide-react";

import { deletePack, setPackStatus, type PacksPageData } from "@/app/packs/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useSync } from "@/context/sync-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import {
  filterPacks,
  ideaToDraft,
  matchesChannelFilter,
  packListTab,
  packSentForReview,
  type Pack,
  type PackDraft,
  type PackIdea,
  type PacksChannelFilter,
  type PacksHistoryFilter,
  type PriceMap,
} from "@/lib/blink/types/packs";
import { cn } from "@/lib/utils";

import { PackCard, type PackAction } from "./pack-card";
import { PackFormDialog } from "./pack-form-dialog";
import { PackIdeas } from "./pack-ideas";

type Tab = "active" | "review" | "history" | "suggested";

export function PacksPageClient({
  data,
  initialFilter = "online",
}: {
  data: PacksPageData;
  /** The quick filter the page opens with (`/packs` = sold on Blink, `/packs/till` = sold at the till). */
  initialFilter?: PacksChannelFilter;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
  const [, startTransition] = useTransition();

  // A filter chosen in the link (`?filter=pos|online|all|review`) wins over the page's own default.
  const fromUrl = useMemo(() => {
    if (typeof window === "undefined") return null;
    const f = new URLSearchParams(window.location.search).get("filter");
    return f === "pos" || f === "online" || f === "all" || f === "review" ? (f as PacksChannelFilter) : null;
  }, []);
  const [tab, setTab] = useState<Tab>(fromUrl === "review" ? "review" : "active");
  const [history, setHistory] = useState<PacksHistoryFilter>("all");
  const [channel, setChannel] = useState<PacksChannelFilter>(fromUrl && fromUrl !== "review" ? fromUrl : initialFilter);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Pack | null>(null);
  const [initial, setInitial] = useState<PackDraft | null>(null);
  const [confirm, setConfirm] = useState<{ action: "archive" | "delete"; pack: Pack } | null>(null);

  const prices = useMemo<PriceMap>(
    () => Object.fromEntries(data.products.map((p) => [p.id, p.price])),
    [data.products]
  );

  // Till prices (and the Blink price kept on this PC) come from the local products; the server's price is the fallback.
  const { db } = useSync();
  const local = useLiveQuery(async () => (db ? await db.products.toArray() : undefined), [db]);
  const tillPrices = useMemo<PriceMap>(() => {
    const m: PriceMap = { ...prices };
    for (const p of local ?? []) m[p.id] = Number(p.pos_price ?? p.price) || 0;
    return m;
  }, [prices, local]);
  const onlinePrices = useMemo<PriceMap>(() => {
    const m: PriceMap = { ...prices };
    for (const p of local ?? []) {
      const v = Number(p.online_price ?? p.price);
      if (v > 0) m[p.id] = v;
    }
    return m;
  }, [prices, local]);

  const refresh = () => startTransition(() => router.refresh());

  const visible = useMemo(() => {
    if (tab === "suggested") return [];
    const q = query.trim().toLowerCase();
    return filterPacks(data.packs, tab, history).filter(
      (p) => matchesChannelFilter(p, channel) && (!q || p.name.toLowerCase().includes(q))
    );
  }, [data.packs, tab, history, query, channel]);

  const counts = useMemo(
    () => ({
      active: filterPacks(data.packs, "active").length,
      review: filterPacks(data.packs, "review").length,
      history: filterPacks(data.packs, "history").length,
    }),
    [data.packs]
  );

  const channelCounts = useMemo(() => {
    const inTab = tab === "suggested" ? [] : filterPacks(data.packs, tab, history);
    return {
      all: inTab.length,
      pos: inTab.filter((p) => matchesChannelFilter(p, "pos")).length,
      online: inTab.filter((p) => matchesChannelFilter(p, "online")).length,
      review: counts.review,
    };
  }, [data.packs, tab, history, counts.review]);
  // "Under review" is a status, so it is also the Under Review tab.
  const pickChannel = (c: PacksChannelFilter) => {
    setChannel(c === "review" ? "all" : c);
    if (c === "review") setTab("review");
    else if (tab === "review") setTab("active");
  };
  const chipOn = (k: PacksChannelFilter) => (k === "review" ? tab === "review" : tab !== "review" && channel === k);
  const channelChips: { key: PacksChannelFilter; label: string }[] = [
    { key: "all", label: t("packs.quick_all") },
    { key: "pos", label: t("packs.quick_pos") },
    { key: "online", label: t("packs.quick_online") },
    { key: "review", label: t("packs.quick_review") },
  ];

  const openCreate = (draft: PackDraft | null = null) => {
    setEditing(null);
    setInitial(draft);
    setFormOpen(true);
  };

  // Search palette "Create pack" (/packs?new=1); same guard as the Create button.
  useDeepLink("new", () => data.products.length > 0 && openCreate());
  // /packs?pack=<id>: open that pack in the form, on the tab it lives in
  useDeepLink("pack", (id) => {
    const p = data.packs.find((x) => x.id === id);
    if (!p) return;
    setTab(packListTab(p.status));
    setChannel("all");
    setEditing(p);
    setInitial(null);
    setFormOpen(true);
  });

  const notifySaved = (saved: Pack, before: Pack["status"] | undefined, created: boolean) => {
    if (packSentForReview(before, saved.status)) {
      toast({ title: t("packs.sent_for_review_title"), description: t("packs.sent_for_review_msg") });
      setTab("review");
    } else {
      toast({ title: created ? t("packs.created_title") : t("packs.saved_title") });
      setTab(packListTab(saved.status));
    }
    setChannel("all");
    refresh();
  };

  const changeStatus = async (pack: Pack, status: "active" | "inactive" | "archived") => {
    setBusyId(pack.id);
    try {
      const res = await setPackStatus(pack.id, status);
      if (res.ok) {
        if (status === "active" && packSentForReview(pack.status, res.data.status)) {
          toast({ title: t("packs.sent_for_review_title"), description: t("packs.sent_for_review_msg") });
          setTab("review");
          setChannel("all");
        } else {
          toast({ title: t("packs.status_updated") });
        }
      } else {
        toast({
          variant: "destructive",
          title: res.code === "stale" ? t("packs.stale_title") : t("packs.error_title"),
          description: res.code === "forbidden" ? t("packs.forbidden") : res.error,
        });
      }
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  const onAction = (action: PackAction, pack: Pack) => {
    switch (action) {
      case "edit":
        setEditing(pack);
        setInitial(null);
        setFormOpen(true);
        return;
      case "archive":
        return setConfirm({ action: "archive", pack });
      case "delete":
        return setConfirm({ action: "delete", pack });
      case "deactivate":
      case "cancel_request":
        return void changeStatus(pack, "inactive");
      case "reactivate":
        return void changeStatus(pack, "active");
    }
  };

  const runConfirmed = async () => {
    if (!confirm) return;
    const { action, pack } = confirm;
    setConfirm(null);
    if (action === "archive") return changeStatus(pack, "archived");
    setBusyId(pack.id);
    try {
      const res = await deletePack(pack.id);
      if (res.ok) toast({ title: t("packs.deleted_title") });
      else toast({ variant: "destructive", title: t("packs.error_title"), description: res.error });
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "active", label: t("packs.tab_active"), count: counts.active },
    { key: "review", label: t("packs.tab_review"), count: counts.review },
    { key: "history", label: t("packs.tab_history"), count: counts.history },
    { key: "suggested", label: t("packs.tab_suggested") },
  ];
  const historyFilters: { key: PacksHistoryFilter; label: string }[] = [
    { key: "all", label: t("packs.filter_all") },
    { key: "inactive", label: t("packs.status_inactive") },
    { key: "archived", label: t("packs.status_archived") },
  ];

  return (
    <div className="space-y-6 p-4 md:p-6">
      <Card className="shadow-lg">
        <CardHeader className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
          <div>
            <CardTitle>{t("packs.title")}</CardTitle>
            <CardDescription>{t("packs.description")}</CardDescription>
          </div>
          <Button className="w-full sm:w-auto" onClick={() => openCreate()} disabled={data.products.length === 0}>
            <Plus className="me-2 h-4 w-4" aria-hidden />
            {t("packs.create_bundle")}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.error ? (
            <div className="space-y-3 py-8 text-center">
              <p className="text-sm text-destructive">{data.error}</p>
              <Button variant="outline" onClick={refresh}>
                {t("packs.retry")}
              </Button>
            </div>
          ) : (
            <>
              <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
                <TabsList className="h-auto flex-wrap">
                  {tabs.map((x) => (
                    <TabsTrigger key={x.key} value={x.key}>
                      {x.label}
                      {x.count ? (
                        <span className="ms-1.5 rounded-full bg-background/60 px-1.5 text-xs tabular-nums">
                          {x.count}
                        </span>
                      ) : null}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>

              {tab === "suggested" ? (
                <PackIdeas
                  ideas={data.ideas}
                  failed={!!data.ideasError}
                  onUse={(idea: PackIdea, title: string) => openCreate(ideaToDraft(idea, title))}
                />
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5" role="group">
                    {channelChips.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        aria-pressed={chipOn(c.key)}
                        onClick={() => pickChannel(c.key)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          chipOn(c.key)
                            ? "border-primary bg-accent text-primary"
                            : "text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {c.label}
                        <span className="ms-1.5 tabular-nums">{channelCounts[c.key]}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-48 flex-1 md:max-w-xs">
                      <Search
                        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden
                      />
                      <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t("packs.search_packs")}
                        className="ps-9"
                      />
                    </div>
                    {tab === "history" && (
                      <div className="flex flex-wrap gap-1.5">
                        {historyFilters.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => setHistory(f.key)}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                              history === f.key
                                ? "border-primary bg-accent text-primary"
                                : "text-muted-foreground hover:bg-muted"
                            )}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {tab === "review" && visible.length > 0 && (
                    <p className="text-sm text-muted-foreground">{t("packs.review_notice")}</p>
                  )}

                  {visible.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-12 text-center">
                      <p className="font-medium">{t("packs.empty_title")}</p>
                      <p className="max-w-sm text-sm text-muted-foreground">{t("packs.empty_desc")}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      {visible.map((p) => (
                        <PackCard key={p.id} pack={p} prices={onlinePrices} tillPrices={tillPrices} busy={busyId === p.id} onAction={onAction} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <PackFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        pack={editing}
        initial={initial}
        products={data.products}
        prices={onlinePrices}
        tillPrices={tillPrices}
        deliveryFee={data.deliveryFee}
        onSaved={(saved, before) => notifySaved(saved, before, !before)}
        onStale={refresh}
      />

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.action === "delete" ? t("packs.delete_title") : t("packs.archive_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.action === "delete" ? t("packs.delete_confirm") : t("packs.archive_confirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("packs.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={runConfirmed}
              className={confirm?.action === "delete" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
            >
              {confirm?.action === "delete" ? t("packs.delete") : t("packs.archive")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
