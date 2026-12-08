"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { BlinkWordmark, Icons } from "@/components/icons";
import { NavSearch } from "@/components/shell/nav-search";
import { SidebarArea, SidebarLink } from "@/components/shell/sidebar-area";
import { SidebarFooter } from "@/components/shell/sidebar-footer";
import { SidebarRailArea, SidebarRailLink } from "@/components/shell/sidebar-rail-area";
import { useSidebarPill } from "@/components/shell/use-sidebar-pill";
import { SidebarStoreCard } from "@/components/shell/sidebar-store-card";
import { useNavStatus } from "@/components/shell/use-nav-status";
import { Sidebar, SidebarContent, SidebarFooter as UiSidebarFooter, SidebarHeader, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { NavStatus } from "@/lib/blink/types/nav";
import { FEATURES } from "@/lib/features";
import { cn } from "@/lib/utils";
import { activeLocation, navForRole, type NavArea, type NavAreaId } from "@/lib/nav-model";
import { useActor } from "@/hooks/use-permission";

/**
 * Every page renders its own layout, so the sidebar is rebuilt on each navigation. What the user arranged
 * (how far the menu is scrolled, which groups are open) is kept here, in memory, and put back at once.
 */
const remembered: { scroll: number; open: Set<NavAreaId> | null } = { scroll: 0, open: null };
// Layout effects do not run on the server; this keeps React quiet there.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The Blink POS sidebar (spec: docs/superpowers/specs/2026-11-29-pos-sidebar-design.md):
 * store card, ⌘K page finder, the everyday pages (one click), the management areas with live
 * counters, Settings at the bottom, user + lock footer.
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
  const actor = useActor();
  const areas = useMemo(() => navForRole(actor, FEATURES, { flexy: flexyOn }), [actor, flexyOn]);
  const { areaId, href } = activeLocation(areas, pathname);
  const [openAreas, setOpenAreas] = useState<Set<NavAreaId>>(() => {
    // The Blink area starts open (its counter and pages are what an online shop watches); after that the
    // user's own choice is kept.
    const open = new Set<NavAreaId>(remembered.open ?? ["online"]);
    if (areaId) open.add(areaId);
    return open;
  });
  useEffect(() => {
    remembered.open = openAreas;
  }, [openAreas]);

  // Put the menu back where it was scrolled, before the browser paints; then make sure the current page's
  // link is on screen (first load, or a page reached another way than the menu).
  const scroller = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = remembered.scroll;
    el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    remembered.scroll = el.scrollTop;
  }, [collapsed]);

  // The highlight pill under the current page's link glides from where it was on the previous page.
  const pill = useRef<HTMLSpanElement>(null);
  useSidebarPill(scroller, pill, !collapsed, [href, collapsed, openAreas, user?.posRole]);

  // Navigating into another area opens it (others stay as the user left them).
  useEffect(() => {
    if (areaId) setOpenAreas((prev) => (prev.has(areaId) ? prev : new Set(prev).add(areaId)));
  }, [areaId]);

  if (!user) return null;
  const closeMobile = () => isMobile && setOpenMobile(false);
  const toggleLabel = t(collapsed ? "sidebar.expand" : "sidebar.collapse");
  const counts = status?.counts;
  const top = areas.filter((a) => !a.bottom);
  const bottom = areas.filter((a) => a.bottom);

  /** The everyday pages and an area left with one page are direct links; the rest are accordions (flyouts on the rail). */
  const renderArea = (area: NavArea) => {
    if (area.flat || area.pages.length === 1) {
      return area.pages.map((page) =>
        collapsed ? (
          <SidebarRailLink key={page.href} page={page} active={page.href === href} counts={counts} />
        ) : (
          <SidebarLink key={page.href} page={page} active={page.href === href} counts={counts} onNavigate={closeMobile} />
        )
      );
    }
    return collapsed ? (
      <SidebarRailArea key={area.id} area={area} active={area.id === areaId} activeHref={href} counts={counts} />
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
        counts={counts}
        onNavigate={closeMobile}
      />
    );
  };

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

      <SidebarContent
        ref={scroller}
        onScroll={(e) => {
          remembered.scroll = e.currentTarget.scrollTop;
        }}
        className={cn("group/side relative isolate", collapsed ? "items-center gap-1 px-2 py-2" : "gap-0.5 px-2.5 py-2")}
      >
        {!collapsed && (
          // Physical left: 0 on purpose: the pill is placed with a measured translate from the scroller's left edge.
          <span ref={pill} aria-hidden style={{ left: 0 }} className="pointer-events-none absolute top-0 -z-10 rounded-xl bg-accent opacity-0 transition-[transform,width,height,opacity] duration-[220ms] ease-[var(--ease-out)]" />
        )}
        {top.map((area, i) => (
          <Fragment key={area.id}>
            {!collapsed && area.flat && <p className="px-2 pb-0.5 pt-1 text-[11px] font-bold text-muted-foreground">{t(area.labelKey as never)}</p>}
            {!area.flat && top[i - 1]?.flat &&
              (collapsed ? <div className="my-1 h-px w-10 bg-border" /> : <p className="mt-2 border-t px-2 pb-0.5 pt-3 text-[11px] font-bold text-muted-foreground">{t("sidebar.caption.manage" as never)}</p>)}
            {renderArea(area)}
          </Fragment>
        ))}
        {bottom.length > 0 && (
          <div className={collapsed ? "mt-auto flex flex-col items-center gap-1 pt-2" : "mt-auto flex flex-col gap-0.5 border-t pt-2"}>{bottom.map(renderArea)}</div>
        )}
      </SidebarContent>

      <UiSidebarFooter className={collapsed ? "px-2 pb-4" : "px-3.5 pb-3.5"}>
        <SidebarFooter user={user} collapsed={collapsed} />
      </UiSidebarFooter>
    </Sidebar>
  );
}
