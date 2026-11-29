"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The store could not be loaded (unknown id, not the owner's, or the server is down). */
export function StoreDetailError({ message }: { message: string }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-3 p-10 text-center" role="alert">
      <p className="text-lg font-bold">{tx("stores.detail.load_failed")}</p>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button asChild variant="outline">
        <Link href="/stores">{tx("stores.title")}</Link>
      </Button>
    </div>
  );
}
