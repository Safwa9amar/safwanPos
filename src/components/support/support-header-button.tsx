"use client";

import { Headset } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth-context";
import { useSupportChatPanel } from "@/context/support-chat-context";
import { useTranslation } from "@/hooks/use-translation";

/** Header "Help / Support" button of the owner: opens the support chat; a dot shows answers not read yet. Nothing for other roles. */
export function SupportHeaderButton() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const ctx = useSupportChatPanel();
  if (!ctx || user?.posRole !== "owner") return null;
  const { chat, openPanel } = ctx;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={chat.unread ? `${t("support.open")}. ${t("support.unread")}` : t("support.open")} onClick={openPanel}>
          <Headset className="h-5 w-5" />
          {chat.unread && <span className="absolute end-1.5 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-destructive" aria-hidden />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("support.open")}</TooltipContent>
    </Tooltip>
  );
}
