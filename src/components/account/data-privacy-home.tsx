"use client";

import Link from "next/link";
import { ChevronRight, FileText, Lock, ScrollText, ShieldCheck, Trash2 } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const ITEMS = [
  { href: "/account/privacy-policy", key: "privacy_policy", icon: ShieldCheck, danger: false },
  { href: "/account/terms", key: "terms_of_service", icon: ScrollText, danger: false },
  { href: "/account/data-usage", key: "data_usage", icon: FileText, danger: false },
  { href: "/account/delete", key: "delete_account", icon: Trash2, danger: true },
] as const;

/** Data & privacy: the app's menu (policy, terms, data usage, delete account) plus its "your data is yours" note. */
export function DataPrivacyHome() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">{tx("account.dp.title")}</h1>
        <p className="text-sm text-muted-foreground">{tx("account.dp.description")}</p>
      </div>

      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {ITEMS.map(({ href, key, icon: Icon, danger }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex items-center gap-3 px-4 py-4 transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            >
              <span className={cn("flex h-9 w-9 items-center justify-center rounded-full", danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className={cn("flex-1 font-medium", danger && "text-destructive")}>{tx(`account.dp.${key}`)}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground rtl:rotate-180" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      <div className="flex items-start gap-3 rounded-2xl bg-muted/60 p-4">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold">{tx("account.dp.info_title")}</p>
          <p className="text-sm text-muted-foreground">{tx("account.dp.info_description")}</p>
        </div>
      </div>
    </div>
  );
}
