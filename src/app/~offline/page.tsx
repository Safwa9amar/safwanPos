"use client";

import Image from "next/image";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Shown by the service worker when a page that needs the server is opened without internet. */
export default function OfflinePage() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <Image src="/blink-logo.png" alt="Blink POS" width={96} height={96} priority />
      <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden />
      <h1 className="font-poppins text-xl font-semibold">{t("sync.offline_page.title")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("sync.offline_page.body")}</p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>{t("sync.offline_page.retry")}</Button>
        <Button variant="outline" asChild>
          <Link href="/pos">{t("sync.offline_page.till")}</Link>
        </Button>
      </div>
    </main>
  );
}
