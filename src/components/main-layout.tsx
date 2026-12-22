"use client";

import { Breadcrumbs } from "@/components/breadcrumbs";
import { SearchPaletteProvider } from "@/components/search/search-palette-provider";
import { SearchTrigger } from "@/components/search/search-trigger";
import { SupportChatProvider } from "@/context/support-chat-context";
import { SupportHeaderButton } from "@/components/support/support-header-button";
import { HeaderInbox } from "@/components/shell/header-inbox";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { SyncPill } from "@/components/sync/sync-pill";
import { OfflineBannersBar } from "@/components/sync/offline-banners-bar";
import { QuickCreateMenu } from "@/components/shell/quick-create-menu";
import { OrdersHeaderLink } from "@/components/orders/orders-header-link";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { GlobalShortcuts } from "@/components/shell/global-shortcuts";
import { NumpadRoot } from "@/components/numpad";
import { LockButton } from "@/components/shell/user-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useAuth } from "@/context/auth-context";
import { PageEnter } from "@/components/shell/page-enter";

// Sidebar widths from the approved design: 264px expanded, 84px rail.
const SIDEBAR_WIDTHS = { "--sidebar-width": "16.5rem", "--sidebar-width-icon": "5.25rem" } as React.CSSProperties;

export function MainLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  return (
    <SupportChatProvider>
    <SearchPaletteProvider>
    <SidebarProvider style={SIDEBAR_WIDTHS}>
      <AppSidebar />
      {/* `min-w-0` stops one wide child (a table, a tab strip) from stretching
          the whole page past the screen on a phone. */}
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/90 px-3 backdrop-blur sm:gap-4 sm:px-6">
          <SidebarTrigger className="md:hidden" />
          <div className="flex min-w-0 flex-1 items-center overflow-hidden"><Breadcrumbs /></div>
          <div className="ms-auto flex shrink-0 items-center justify-end gap-1 sm:gap-2">
            {user && <SyncPill />}
            {user && <QuickCreateMenu />}
            {/* Phones: search lives in the side menu and orders under "Selling on Blink", to keep the header light. */}
            {user && <div className="hidden md:block"><SearchTrigger /></div>}
            {user && <div className="hidden md:block"><OrdersHeaderLink /></div>}
            {user && <HeaderInbox />}
            {/* Owner only; below sm it lives in the user menu and the search palette to keep the header inside a 360px screen. */}
            <div className="hidden sm:block"><SupportHeaderButton /></div>
            {/* Below sm these two hide to keep the header inside a 360px screen; both live in /settings. */}
            <div className="hidden sm:block"><LanguageSwitcher /></div>
            <div className="hidden sm:block"><ThemeToggle /></div>
            {user && <LockButton />}
          </div>
        </header>
        {user && <GlobalShortcuts />}
        <NumpadRoot />
        {user && <OfflineBannersBar />}
        <PageEnter>{children}</PageEnter>
      </SidebarInset>
    </SidebarProvider>
    </SearchPaletteProvider>
    </SupportChatProvider>
  );
}
