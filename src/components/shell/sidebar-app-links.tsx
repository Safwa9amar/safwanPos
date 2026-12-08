"use client";

import { Apple, Play } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { APP_LINKS } from "@/lib/app-links";

/** "Get the Blink app": links to the mobile app on Google Play and the App Store. */
export function SidebarAppLinks() {
  const { t } = useTranslation();
  const stores = [
    { href: APP_LINKS.googlePlay, label: t("sidebar.app.googlePlay"), Icon: Play },
    { href: APP_LINKS.appStore, label: t("sidebar.app.appStore"), Icon: Apple },
  ].filter((s) => s.href);
  if (stores.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-1 text-start text-[11px] font-semibold text-muted-foreground">{t("sidebar.getApp")}</p>
      <div className="flex gap-2">
        {stores.map(({ href, label, Icon }) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-foreground px-2 py-2 text-[12px] font-bold text-background outline-none transition hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
