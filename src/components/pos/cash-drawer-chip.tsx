"use client";

import { ArrowDownLeft, ArrowUpRight, ChevronDown, Lock, Wallet } from "lucide-react";

import { CloseDrawerDialog, MovementDialog, OpenDrawerDialog } from "@/components/cash/cash-drawer-dialogs";
import { MoneyText } from "@/components/cash/cash-parts";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/auth-context";
import type { CashDrawer } from "@/hooks/use-cash-drawer";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { usePermission } from "@/hooks/use-permission";

/**
 * The cash drawer of this till, small enough for the top card of the till: "Drawer closed - Open" or "Drawer open since 09:12 - expected X" with
 * a menu (cash in, cash out, close). On a phone only the icon shows, coloured by state. Also mounts the drawer's dialogs.
 */
export function CashDrawerChip({ drawer }: { drawer: CashDrawer }) {
  const { t, language } = useTranslation();
  const hasDrawer = usePermission("cash_drawer");
  const { formatCurrency } = useCurrency();
  // Only people with `cash_drawer` (not repair staff, who cannot sell) have a drawer.
  if (!hasDrawer || !drawer.loaded) return null;

  const session = drawer.session;
  const since = session ? new Date(session.opened_at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) : "";
  const expectedText = drawer.expected !== null ? formatCurrency(drawer.expected) : "";
  const label = session ? t("cash.chip.openSince", { time: since }) + (expectedText ? ` · ${t("cash.chip.expected", { amount: expectedText })}` : "") : `${t("cash.chip.closed")} · ${t("cash.chip.openAction")}`;

  return (
    <>
      {session ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" aria-label={label} title={label} className="swap-in max-w-full gap-2 border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
              <Wallet className="h-4 w-4 shrink-0" aria-hidden />
              <span className="hidden min-w-0 truncate sm:inline">
                {t("cash.chip.openSince", { time: since })}
                {drawer.expected !== null && (
                  <>
                    {" · "}
                    {t("cash.chip.expectedLabel")} <MoneyText value={drawer.expected} />
                  </>
                )}
              </span>
              <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[12rem]">
            <DropdownMenuItem onSelect={() => drawer.setDialog("in")}>
              <ArrowDownLeft className="me-2 h-4 w-4 text-emerald-600" aria-hidden />
              {t("cash.menu.in")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => drawer.setDialog("out")}>
              <ArrowUpRight className="me-2 h-4 w-4 text-red-600" aria-hidden />
              {t("cash.menu.out")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => drawer.setDialog("close")}>
              <Lock className="me-2 h-4 w-4" aria-hidden />
              {t("cash.menu.close")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button type="button" variant="outline" size="sm" aria-label={label} title={label} onClick={() => drawer.setDialog("open")} className={cn("swap-in max-w-full gap-2 border-amber-500/50 text-amber-700 dark:text-amber-400")}>
          <Wallet className="h-4 w-4 shrink-0" aria-hidden />
          <span className="hidden min-w-0 truncate sm:inline">{t("cash.chip.closed")} · {t("cash.chip.openAction")}</span>
        </Button>
      )}
      <OpenDrawerDialog drawer={drawer} />
      <MovementDialog drawer={drawer} />
      <CloseDrawerDialog drawer={drawer} />
    </>
  );
}
