"use client";

import Link from "next/link";
import { Bike, ChevronRight, UserCheck } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Shortcuts from the store page to Manage Riders and My Customers (the app's Store Settings rows). */
export function StoreLinks() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const items = [
    { href: "/store/riders", icon: Bike, title: tx("riders.title"), sub: tx("riders.row_sub") },
    { href: "/store/customers", icon: UserCheck, title: tx("private_customers.title"), sub: tx("private_customers.private_sub") },
  ];
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-3 px-4 pb-6 sm:grid-cols-2 md:px-6">
      {items.map(({ href, icon: Icon, title, sub }) => (
        <Link
          key={href}
          href={href}
          className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
            <Icon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{title}</span>
            <span className="block truncate text-xs text-muted-foreground">{sub}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground rtl:rotate-180" />
        </Link>
      ))}
    </div>
  );
}
