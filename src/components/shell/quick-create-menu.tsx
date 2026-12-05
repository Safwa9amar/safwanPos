"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { quickCreateSections, type SearchActionDef } from "@/components/search/search-actions";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

/**
 * Header "Create ＋" button: every quick "new …" action the role can use, grouped
 * (sell, products, buying, money, more). Same action list and role rules as the ⌘K
 * palette (search-actions.ts). Alt+N toggles it from anywhere.
 */
export function QuickCreateMenu() {
  const { t } = useTranslation();
  const tr = (key: string) => t(key as never) as string;
  const router = useRouter();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const sections = useMemo(() => quickCreateSections(user?.posRole), [user?.posRole]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyN") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (sections.length === 0) return null;

  const go = (a: SearchActionDef) => {
    setOpen(false);
    if (a.href) router.push(a.href);
  };

  const label = tr("shell.quick_create.button");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={`${label} (Alt+N)`}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-full bg-primary px-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 sm:px-3.5",
            open && "ring-2 ring-primary/30"
          )}
        >
          <Plus className="h-[18px] w-[18px]" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(92vw,34rem)] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-semibold">{tr("shell.quick_create.title")}</p>
          <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Alt+N</kbd>
        </div>
        <div className="grid max-h-[70vh] gap-x-3 gap-y-4 overflow-y-auto p-3 sm:grid-cols-2">
          {sections.map(({ group, actions }) => (
            <section key={group} className="min-w-0">
              <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase text-muted-foreground">
                {tr(`shell.quick_create.groups.${group}`)}
              </p>
              <ul className="space-y-0.5">
                {actions.map((a) => {
                  const Icon = a.icon;
                  return (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => go(a)}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-start text-sm transition hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 truncate font-medium">{tr(a.labelKey)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{tr("shell.quick_create.tip")}</p>
      </PopoverContent>
    </Popover>
  );
}
