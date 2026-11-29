"use client";

import { Loader2, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Loading skeleton, error with retry, or the "no data yet" empty state of a dashboard. */
export function DashboardState({
  status,
  message,
  onRetry,
  retrying,
}: {
  status: "loading" | "error" | "empty";
  message?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  if (status === "loading") {
    return (
      <div className="space-y-3" aria-busy="true" aria-live="polite">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-10 text-center" role={status === "error" ? "alert" : undefined}>
      <p className="font-semibold">{tx(status === "error" ? "dashboard.load_error_title" : "dashboard.empty_title")}</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {status === "error" ? message || tx("dashboard.load_error_sub") : tx("dashboard.empty_sub")}
      </p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          {retrying ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <RefreshCw className="me-2 h-4 w-4" />}
          {tx("dashboard.retry")}
        </Button>
      )}
    </div>
  );
}
