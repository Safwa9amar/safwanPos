"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";

import { useSearchPalette } from "@/components/search/search-palette-context";
import { useTranslation } from "@/hooks/use-translation";
import type { NavArea } from "@/lib/nav-model";

/**
 * "Search…" pill in the sidebar. Opens the global search palette (pages,
 * actions and store records; Cmd/Ctrl+K is bound by SearchPaletteProvider).
 * `areas` is kept for the sidebar's call site; the palette reads the role's pages itself.
 */
export function NavSearch({ onNavigate }: { areas?: NavArea[]; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { open } = useSearchPalette();
  const [mac, setMac] = useState(false);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  return (
    <button
      type="button"
      onClick={() => {
        onNavigate?.(); // closes the mobile sheet
        open();
      }}
      className="flex w-full items-center gap-2 rounded-full border bg-card px-3 py-2 text-[13px] text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
    >
      <Search className="h-4 w-4" />
      <span className="flex-1 text-start">{t("search.pill" as never)}</span>
      <kbd className="rounded-md bg-muted px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground">
        {mac ? "⌘K" : "Ctrl K"}
      </kbd>
    </button>
  );
}
