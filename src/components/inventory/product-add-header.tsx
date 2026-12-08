"use client";

import { PackagePlus } from "lucide-react";

import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useTranslation } from "@/hooks/use-translation";

/** Fixed top of the add sheet. The sheet's own close button sits at the end edge (hence the end padding). */
export function ProductAddHeader() {
  const { t } = useTranslation();
  return (
    <header className="flex shrink-0 items-center gap-3 border-b bg-card py-3.5 ps-4 pe-12">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
        <PackagePlus className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <SheetTitle className="truncate text-base font-extrabold">{t("inventory.addProduct")}</SheetTitle>
        <SheetDescription className="truncate text-xs">{t("inventory.add.subtitle")}</SheetDescription>
      </div>
    </header>
  );
}
