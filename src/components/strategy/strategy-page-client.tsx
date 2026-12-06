"use client";

import { useState } from "react";
import { Bot, Lightbulb, RefreshCw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getChatHistory, getStrategy } from "@/app/strategy/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Skeleton } from "@/components/ui/skeleton";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { STRATEGY_CHAT_KEY, STRATEGY_KEY } from "@/lib/offline/reports-keys";
import { ensureOk } from "@/lib/offline/snapshots";
import type { AiMessage, StrategyData } from "@/lib/strategy";
import { BlinkAiChat } from "./blink-ai-chat";
import { StrategyOverview } from "./strategy-overview";

/** The plan and the conversation are saved copies (`reports.strategy`, `reports.strategy.chat`), so the page opens offline. */
export function StrategyPageClient() {
  const { t } = useTranslation();
  const [tab, setTab] = useState("overview");
  const [forbidden, setForbidden] = useState(false);

  const strategy = useSnapshot<StrategyData>(
    STRATEGY_KEY,
    async () => {
      const res = await getStrategy();
      if (!res.ok && res.code === "403") setForbidden(true);
      return ensureOk(res).strategy;
    },
    { minRole: "admin" }
  );
  const chat = useSnapshot<{ messages: AiMessage[] }>(STRATEGY_CHAT_KEY, async () => ({ messages: ensureOk(await getChatHistory()).messages }), { minRole: "admin" });
  const pending = strategy.loading || chat.loading;
  const refresh = () => void Promise.all([strategy.refresh(), chat.refresh()]);

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Lightbulb className="h-6 w-6 text-primary" />
            {t("strategy.page_title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("strategy.page_subtitle")}</p>
        </div>
        <Button variant="outline" size="sm" disabled={pending} onClick={refresh}>
          <RefreshCw className={`me-2 h-4 w-4 ${pending ? "animate-spin" : ""}`} />
          {t("strategy.refresh")}
        </Button>
      </div>

      <SavedDataNote savedAt={strategy.savedAt} fromCache={strategy.fromCache} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="overview">
            <Lightbulb className="me-2 h-4 w-4" />
            {t("strategy.tab_overview")}
          </TabsTrigger>
          <TabsTrigger value="ai">
            <Bot className="me-2 h-4 w-4" />
            {t("strategy.tab_ai")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          {strategy.data ? (
            <StrategyOverview data={strategy.data} onAskAi={() => setTab("ai")} />
          ) : strategy.loading ? (
            <Skeleton className="h-72 w-full rounded-2xl" />
          ) : strategy.notSaved && !forbidden ? (
            <NotSavedYet onRetry={refresh} />
          ) : (
            <Alert variant="destructive">
              <AlertTitle>{forbidden ? t("strategy.role_blocked") : t("strategy.error_title")}</AlertTitle>
              <AlertDescription className="flex items-center justify-between gap-3">
                <span>{forbidden ? "" : strategy.error || t("strategy.error_sub")}</span>
                {!forbidden && (
                  <Button size="sm" variant="outline" onClick={refresh}>
                    {t("strategy.retry")}
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>

        <TabsContent value="ai" className="mt-4">
          <BlinkAiChat messages={chat.data?.messages ?? []} historyFailed={!chat.data && !chat.loading && !chat.notSaved} onSent={() => void chat.refresh()} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
