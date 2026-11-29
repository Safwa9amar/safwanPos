import { redirect } from "next/navigation";

import { MainLayout } from "@/components/main-layout";
import { AuthGuard } from "@/components/auth-guard";
import { StrategyPageClient } from "@/components/strategy/strategy-page-client";
import { getSession } from "@/lib/blink/session";
import { getChatHistory, getStrategy } from "./actions";

export const dynamic = "force-dynamic";

export default async function StrategyPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [strategy, chat] = await Promise.all([getStrategy(), getChatHistory()]);

  return (
    <AuthGuard>
      <MainLayout>
        <StrategyPageClient
          strategy={strategy.ok ? strategy.strategy : null}
          strategyError={strategy.ok ? null : strategy.error}
          forbidden={!strategy.ok && strategy.code === "403"}
          initialMessages={chat.ok ? chat.messages : []}
          historyFailed={!chat.ok}
        />
      </MainLayout>
    </AuthGuard>
  );
}
