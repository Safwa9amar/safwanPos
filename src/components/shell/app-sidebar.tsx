"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { BlinkWordmark, Icons } from "@/components/icons";
import { NavSearch } from "@/components/shell/nav-search";
import { SidebarArea } from "@/components/shell/sidebar-area";
import { SidebarFooter } from "@/components/shell/sidebar-footer";
import { SidebarRailArea } from "@/components/shell/sidebar-rail-area";
import { SidebarStoreCard } from "@/components/shell/sidebar-store-card";
import { useNavStatus } from "@/components/shell/use-nav-status";
import { Sidebar, SidebarContent, SidebarFooter as UiSidebarFooter, SidebarHeader, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { NavStatus } from "@/lib/blink/types/nav";
import { FEATURES } from "@/lib/features";
import { activeLocation, navForRole, type NavAreaId } from "@/lib/nav-model";

/**
 * The Blink POS sidebar (spec: docs/superpowers/specs/2026-11-29-pos-sidebar-design.md):
 * store card, ⌘K page finder, 6 areas with live counters, user + lock footer.
 * Collapses to an 84px rail whose areas open a flyout; a sheet on phones.
 */
export function AppSidebar({ status: statusOverride }: { /** Fixed data instead of polling (previews). */ status?: NavStatus | null } = {}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const { t } = useTranslation();
  const { state, isMobile, toggleSidebar, setOpenMobile } = useSidebar();
  const polled = useNavStatus();
  const status = statusOverride !== undefined ? statusOverride : polled;
  const collapsed = state === "collapsed" && !isMobile;

  const flexyOn = status?.flexy === true;
  const areas = useMemo(() => navForRole(user?.posRole, FEATURES, { flexy: flexyOn }), [user?.posRole, flexyOn]);
  const { areaId, href } = activeLocation(areas, pathname);
  const [openAreas, setOpenAreas] = useState<Set<NavAreaId>>(() => new Set(areaId ? [areaId] : []));

  // Navigating into another area opens it (others stay as the user left them).
  useEffect(() => {
    if (areaId) setOpenAreas((prev) => (prev.has(areaId) ? prev : new Set(prev).add(areaId)));
  }, [areaId]);

  if (!user) return null;
  const closeMobile = () => isMobile && setOpenMobile(false);
  const toggleLabel = t(collapsed ? "sidebar.expand" : "sidebar.collapse");

  return (
    <Sidebar collapsible="icon" className="border-e bg-card">
      <SidebarHeader className={collapsed ? "items-center gap-3 px-2 pt-4" : "gap-3 px-3.5 pt-4"}>
        <div className={collapsed ? "flex flex-col items-center gap-3" : "flex items-center justify-between px-1.5"}>
          <Link href="/pos" aria-label={t("sidebar.brand")} onClick={closeMobile}>
            {collapsed ? <Icons.logo className="h-10 w-10" /> : <BlinkWordmark className="h-7 w-auto" />}
          </Link>
          {!isMobile && (
            <button
              type="button"
              onClick={toggleSidebar}
              title={toggleLabel}
              aria-label={toggleLabel}
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border bg-card text-muted-foreground transition hover:text-foreground"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4 rtl:-scale-x-100" />
              ) : (
                <PanelLeftClose className="h-4 w-4 rtl:-scale-x-100" />
              )}
            </button>
          )}
        </div>
        <SidebarStoreCard user={user} status={status} collapsed={collapsed} />
        {!collapsed && <NavSearch areas={areas} onNavigate={closeMobile} />}
      </SidebarHeader>

      <SidebarContent className={collapsed ? "items-center gap-1 px-2 py-2" : "gap-0.5 px-2.5 py-2"}>
        {areas.map((area) =>
          collapsed ? (
            <SidebarRailArea
              key={area.id}
              area={area}
              active={area.id === areaId}
              activeHref={href}
              counts={status?.counts}
            />
          ) : (
            <SidebarArea
              key={area.id}
              area={area}
              active={area.id === areaId}
              activeHref={href}
              open={openAreas.has(area.id)}
              onOpenChange={(o) =>
                setOpenAreas((prev) => {
                  const next = new Set(prev);
                  if (o) next.add(area.id);
                  else next.delete(area.id);
                  return next;
                })
              }
              counts={status?.counts}
              onNavigate={closeMobile}
            />
          )
        )}
      </SidebarContent>

      <UiSidebarFooter className={collapsed ? "px-2 pb-4" : "px-3.5 pb-3.5"}>
        <SidebarFooter user={user} collapsed={collapsed} />
      </UiSidebarFooter>
    </Sidebar>
  );
}
