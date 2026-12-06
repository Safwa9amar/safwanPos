"use client";

import { WifiOff } from "lucide-react";

import { useConnectivityGate } from "@/hooks/use-connectivity-gate";
import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * One plain line saying why a control is disabled with no internet. Render it only when `useCanActOnline()` is false: while the connection is
 * still being checked (first moments after load) it shows nothing (the controls are disabled, but nothing says "offline" yet).
 */
export function OfflineNote({ messageKey = "storesArea.read_only", title, className }: { messageKey?: string; title?: string; className?: string }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  if (useConnectivityGate() === "pending") return null;
  return (
    <div className={`flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm ${className ?? ""}`} role="status">
      <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <p>{tx(messageKey)}</p>
      </div>
    </div>
  );
}
