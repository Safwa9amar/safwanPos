"use client";

import { useRouter } from "next/navigation";

import { useLockTill } from "@/hooks/use-lock-till";
import { useShortcut } from "@/hooks/use-shortcuts";

/** The shortcuts that work on every screen: lock the till and jump to the everyday pages (Settings > Keyboard shortcuts). */
export function GlobalShortcuts() {
  const router = useRouter();
  const { lock, pending } = useLockTill();
  useShortcut("lock", () => {
    if (!pending) lock();
  });
  useShortcut("go_till", () => router.push("/pos"));
  useShortcut("go_orders", () => router.push("/orders"));
  useShortcut("go_products", () => router.push("/inventory"));
  useShortcut("go_customers", () => router.push("/customers"));
  useShortcut("go_suppliers", () => router.push("/suppliers"));
  useShortcut("go_history", () => router.push("/reports/history"));
  useShortcut("go_expenses", () => router.push("/expenses"));
  useShortcut("go_cash", () => router.push("/cash-sessions"));
  useShortcut("go_reports", () => router.push("/reports"));
  useShortcut("go_settings", () => router.push("/settings"));
  return null;
}
