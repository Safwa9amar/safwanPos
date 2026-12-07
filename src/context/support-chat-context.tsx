"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { SupportChatPanel } from "@/components/support/support-chat-panel";
import { useSupportChat, type SupportChat } from "@/hooks/use-support-chat";

interface SupportChatContextValue {
  chat: SupportChat;
  open: boolean;
  setOpen: (open: boolean) => void;
  openPanel: () => void;
}

const SupportChatContext = createContext<SupportChatContextValue | null>(null);

/** The support chat of the owner: one conversation shared by the header button (unread dot), the user menu, the palette and the panel. */
export function SupportChatProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const chat = useSupportChat(open);
  const openPanel = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ chat, open, setOpen, openPanel }), [chat, open, openPanel]);
  return (
    <SupportChatContext.Provider value={value}>
      {children}
      {chat.enabled && <SupportChatPanel chat={chat} open={open} setOpen={setOpen} />}
    </SupportChatContext.Provider>
  );
}

/** Null outside the provider (the login pages): the entry points then show nothing. */
export const useSupportChatPanel = () => useContext(SupportChatContext);
