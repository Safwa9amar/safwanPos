"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";

import { CounterPill } from "@/components/shell/counter-pill";
import { useShortcutText } from "@/components/shell/shortcut-hint";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useTranslation } from "@/hooks/use-translation";
import type { NavStatus } from "@/lib/blink/types/nav";
import type { NavArea, NavPage } from "@/lib/nav-model";
import { navShortcutId } from "@/lib/shortcuts/model";
import { cn } from "@/lib/utils";

/** A page as a direct row of the expanded sidebar (the everyday list, or an area left with one page). */
export function SidebarLink({ page, active, counts, onNavigate }: { page: NavPage; active: boolean; counts: NavStatus["counts"] | undefined; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const Icon = page.icon;
  // The keys that open the page (Settings > Keyboard shortcuts), next to its name and in the tooltip.
  const keys = useShortcutText(navShortcutId(page.href));
  return (
    <Link
      href={page.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={keys ? `${t(page.labelKey as never)} (${keys})` : undefined}
      className={cn(
        "press flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm font-semibold transition-[color,background-color,scale] [--press-scale:0.985] hover:bg-muted/70",
        active ? "text-primary" : "text-foreground/80"
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors",
          active ? "bg-primary text-primary-foreground shadow-[0_6px_14px_hsl(var(--primary)/0.35)]" : "bg-muted text-muted-foreground"
        )}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="flex-1 truncate text-start">{t(page.labelKey as never)}</span>
      {page.counter && <CounterPill value={counts?.[page.counter.key]} tone={page.counter.tone} />}
      <ShortcutKeys keys={keys} />
    </Link>
  );
}

/** The keys that open a link, as one small key cap. Hidden on phones and tablets (no keyboard). */
function ShortcutKeys({ keys }: { keys: string }) {
  if (!keys) return null;
  return (
    <kbd className="hidden shrink-0 rounded-md border border-border bg-muted px-1 py-0.5 font-sans text-[9.5px] font-bold leading-none text-muted-foreground kbd:inline-block" dir="ltr" aria-hidden>
      {keys}
    </kbd>
  );
}

/** A page inside an area: its row, with the keys that open it. */
function AreaPageLink({ page, on, counts, onNavigate }: { page: NavPage; on: boolean; counts: NavStatus["counts"] | undefined; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const PageIcon = page.icon;
  const keys = useShortcutText(navShortcutId(page.href));
  return (
    <Link
      href={page.href}
      onClick={onNavigate}
      aria-current={on ? "page" : undefined}
      title={keys ? `${t(page.labelKey as never)} (${keys})` : undefined}
      className={cn(
        "press ms-2 flex items-center gap-2.5 rounded-full px-2.5 py-2 text-[13.5px] transition-[color,background-color,scale] [--press-scale:0.985]",
        on
          ? "bg-accent font-bold text-primary group-data-[pill=on]/side:bg-transparent"
          : "font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground"
      )}
    >
      <PageIcon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate">{t(page.labelKey as never)}</span>
      {page.counter && <CounterPill value={counts?.[page.counter.key]} tone={page.counter.tone} />}
      <ShortcutKeys keys={keys} />
    </Link>
  );
}

/** One expandable area of the expanded sidebar: icon tile, label, counter, its pages. */
export function SidebarArea({
  area,
  active,
  activeHref,
  open,
  onOpenChange,
  counts,
  onNavigate,
}: {
  area: NavArea;
  active: boolean;
  activeHref: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  counts: NavStatus["counts"] | undefined;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const Icon = area.icon;
  // Sub-headings only when this role's pages span more than one group.
  const grouped = new Set(area.pages.map((p) => p.group)).size > 1;
  // Opening an area near the bottom (Settings) must not leave its pages below the fold.
  const box = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) {
      const id = setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
      wasOpen.current = open;
      return () => clearTimeout(id);
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <Collapsible ref={box} open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            "press flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm font-semibold transition-[color,background-color,scale] [--press-scale:0.985] hover:bg-muted/70",
            active ? "text-primary" : "text-foreground/80"
          )}
        >
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-[0_6px_14px_hsl(var(--primary)/0.35)]"
                : "bg-muted text-muted-foreground"
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
          </span>
          <span className="flex-1 truncate text-start">{t(area.labelKey as never)}</span>
          {area.counter && !open && <CounterPill value={counts?.[area.counter.key]} tone={area.counter.tone} />}
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform duration-[180ms]", open && "rotate-180")}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mb-1 ms-[26px] mt-0.5 flex flex-col gap-0.5 border-s-2 border-primary/15 py-0.5">
          {area.pages.map((page, i) => {
            const on = page.href === activeHref;
            const heading = grouped && page.group && page.group !== area.pages[i - 1]?.group ? page.group : null;
            return (
              <Fragment key={page.href}>
              {heading && <div className="ms-4 px-1 pb-0.5 pt-2 text-[10.5px] font-bold text-muted-foreground/70 first:pt-0.5">{t(`sidebar.group.${heading}` as never)}</div>}
              <AreaPageLink page={page} on={on} counts={counts} onNavigate={onNavigate} />
              </Fragment>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
