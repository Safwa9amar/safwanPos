"use client";

import { Search } from "lucide-react";

import { useSearchPalette } from "@/components/search/search-palette-context";
import { useTranslation } from "@/hooks/use-translation";

/** Search icon button for the mobile header (the sidebar pill is hidden in the sheet-less layout). */
export function SearchTrigger() {
  const { t } = useTranslation();
  const { open } = useSearchPalette();
  const label = t("search.open_search" as never) as string;
  return (
    <button
      type="button"
      onClick={open}
      title={label}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
    >
      <Search className="h-[18px] w-[18px]" />
    </button>
  );
}
