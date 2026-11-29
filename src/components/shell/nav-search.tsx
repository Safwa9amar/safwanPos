"use client";

import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useTranslation } from "@/hooks/use-translation";
import type { NavArea } from "@/lib/nav-model";

/** "Find a page…" pill + ⌘K / Ctrl+K palette over every page the role can open. */
export function NavSearch({ areas, onNavigate }: { areas: NavArea[]; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    onNavigate?.();
    startNavigationProgress();
    router.push(href);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-full border bg-card px-3 py-2 text-[13px] text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
      >
        <Search className="h-4 w-4" />
        <span className="flex-1 text-start">{t("sidebar.find_page")}</span>
        <kbd className="rounded-md bg-muted px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground">
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder={t("sidebar.find_page")} />
        <CommandList>
          <CommandEmpty>{t("sidebar.find_empty")}</CommandEmpty>
          {areas.map((area) => (
            <CommandGroup key={area.id} heading={t(area.labelKey as never)}>
              {area.pages.map((page) => {
                const Icon = page.icon;
                const label = t(page.labelKey as never);
                return (
                  <CommandItem key={page.href} value={`${label} ${page.href}`} onSelect={() => go(page.href)}>
                    <Icon className="me-2 h-4 w-4" />
                    {label}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
