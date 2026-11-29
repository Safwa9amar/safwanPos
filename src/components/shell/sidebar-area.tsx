"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { CounterPill } from "@/components/shell/counter-pill";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useTranslation } from "@/hooks/use-translation";
import type { NavStatus } from "@/lib/blink/types/nav";
import type { NavArea } from "@/lib/nav-model";
import { cn } from "@/lib/utils";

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

  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm font-semibold transition-colors hover:bg-muted/70",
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
            className={cn("h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform", open && "rotate-180")}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mb-1 ms-[26px] mt-0.5 flex flex-col gap-0.5 border-s-2 border-primary/15 py-0.5">
          {area.pages.map((page) => {
            const PageIcon = page.icon;
            const on = page.href === activeHref;
            return (
              <Link
                key={page.href}
                href={page.href}
                onClick={onNavigate}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "ms-2 flex items-center gap-2.5 rounded-full px-2.5 py-2 text-[13.5px] transition-colors",
                  on
                    ? "bg-accent font-bold text-primary"
                    : "font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                )}
              >
                <PageIcon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{t(page.labelKey as never)}</span>
                {page.counter && <CounterPill value={counts?.[page.counter.key]} tone={page.counter.tone} />}
              </Link>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
