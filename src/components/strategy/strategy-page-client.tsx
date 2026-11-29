"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bot, Lightbulb, RefreshCw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import type { AiMessage, StrategyData } from "@/lib/strategy";
import { BlinkAiChat } from "./blink-ai-chat";
import { StrategyOverview } from "./strategy-overview";

interface Props {
  strategy: StrategyData | null;
  strategyError: string | null;
  forbidden: boolean;
  initialMessages: AiMessage[];
  historyFailed: boolean;
}

export function StrategyPageClient({ strategy, strategyError, forbidden, initialMessages, historyFailed }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [tab, setTab] = useState("overview");
  const [pending, startTransition] = useTransition();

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
        <Button variant="outline" size="sm" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
          <RefreshCw className={`me-2 h-4 w-4 ${pending ? "animate-spin" : ""}`} />
          {t("strategy.refresh")}
        </Button>
      </div>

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
          {strategy ? (
            <StrategyOverview data={strategy} onAskAi={() => setTab("ai")} />
          ) : (
            <Alert variant="destructive">
              <AlertTitle>{forbidden ? t("strategy.role_blocked") : t("strategy.error_title")}</AlertTitle>
              <AlertDescription className="flex items-center justify-between gap-3">
                <span>{forbidden ? "" : strategyError || t("strategy.error_sub")}</span>
                {!forbidden && (
                  <Button size="sm" variant="outline" onClick={() => router.refresh()}>
                    {t("strategy.retry")}
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>

        <TabsContent value="ai" className="mt-4">
          <BlinkAiChat initialMessages={initialMessages} historyFailed={historyFailed} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
