"use client";

import Link from "next/link";
import { useState } from "react";

import { COUNTER_TONES, CounterPill } from "@/components/shell/counter-pill";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import type { NavStatus } from "@/lib/blink/types/nav";
import { formatCount, type NavArea, type NavPage } from "@/lib/nav-model";
import { cn } from "@/lib/utils";

/** A page as a direct tile of the collapsed rail (the everyday list, or an area left with one page). */
export function SidebarRailLink({ page, active, counts }: { page: NavPage; active: boolean; counts: NavStatus["counts"] | undefined }) {
  const { t } = useTranslation();
  const Icon = page.icon;
  const label = t(page.labelKey as never);
  const dot = page.counter ? formatCount(counts?.[page.counter.key]) : null;
  return (
    <Link
      href={page.href}
      title={label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "press relative flex w-16 flex-col items-center gap-1 rounded-2xl py-2 text-[10.5px] font-semibold transition-[color,background-color,scale] [--press-scale:0.97]",
        active ? "bg-accent text-primary" : "text-muted-foreground hover:bg-muted/70"
      )}
    >
      <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl transition-colors", active && "bg-primary text-primary-foreground shadow-[0_6px_14px_hsl(var(--primary)/0.35)]")}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="w-full truncate px-1 text-center">{label}</span>
      {dot && page.counter && (
        <span className={cn("absolute end-1.5 top-0.5 rounded-full border-2 border-card px-1 text-[10px] font-bold leading-4", COUNTER_TONES[page.counter.tone])}>{dot}</span>
      )}
    </Link>
  );
}

/** One area of the collapsed rail: icon tile + short label; tap opens a flyout with its pages. */
export function SidebarRailArea({
  area,
  active,
  activeHref,
  counts,
}: {
  area: NavArea;
  active: boolean;
  activeHref: string | null;
  counts: NavStatus["counts"] | undefined;
}) {
  const { t } = useTranslation();
  const { dir } = useLanguage();
  const [open, setOpen] = useState(false);
  const Icon = area.icon;
  const label = t(area.labelKey as never);
  const dot = area.counter ? formatCount(counts?.[area.counter.key]) : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={label}
          className={cn(
            "press relative flex w-16 flex-col items-center gap-1 rounded-2xl py-2 text-[10.5px] font-semibold transition-[color,background-color,scale] [--press-scale:0.97]",
            active || open ? "bg-accent text-primary" : "text-muted-foreground hover:bg-muted/70"
          )}
        >
          <span
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-xl transition-colors",
              active && "bg-primary text-primary-foreground shadow-[0_6px_14px_hsl(var(--primary)/0.35)]"
            )}
          >
            <Icon className="h-5 w-5" />
          </span>
          <span className="w-full truncate px-1 text-center">{label}</span>
          {dot && (
            <span className={cn("absolute end-1.5 top-0.5 rounded-full border-2 border-card px-1 text-[10px] font-bold leading-4", area.counter && COUNTER_TONES[area.counter.tone])}>
              {dot}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side={dir === "rtl" ? "left" : "right"} align="start" sideOffset={10} className="w-56 rounded-2xl p-2">
        <p className="px-2 pb-1.5 pt-1 text-sm font-bold">{label}</p>
        <div className="flex flex-col gap-0.5">
          {area.pages.map((page) => {
            const PageIcon = page.icon;
            const on = page.href === activeHref;
            return (
              <Link
                key={page.href}
                href={page.href}
                onClick={() => setOpen(false)}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "press flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] transition-[color,background-color,scale] [--press-scale:0.985]",
                  on ? "bg-accent font-bold text-primary" : "font-medium text-foreground/80 hover:bg-muted"
                )}
              >
                <PageIcon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{t(page.labelKey as never)}</span>
                {page.counter && <CounterPill value={counts?.[page.counter.key]} tone={page.counter.tone} />}
              </Link>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
