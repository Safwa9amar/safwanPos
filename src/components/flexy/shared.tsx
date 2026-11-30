"use client";

import Link from "next/link";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { errorKey, statusTone, type StatusTone } from "@/lib/flexy";
import type { FlexyStatus } from "@/lib/blink/types/flexy";
import { cn } from "@/lib/utils";

const TONE: Record<StatusTone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/20 text-warning-foreground dark:text-warning",
  destructive: "bg-destructive/15 text-destructive",
  muted: "bg-muted text-muted-foreground",
};

/** Pending / Sent / Failed (refunded) ... as a badge. */
export function StatusBadge({ status }: { status: FlexyStatus }) {
  const { t } = useTranslation();
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[statusTone(status)])}>
      {t(`flexy.status.${status}` as never)}
    </span>
  );
}

/** A plain-words error; "not enough Blink Cash" links the owner to /blink-cash. */
export function ErrorNote({ code, message }: { code?: string | null; message?: string | null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const key = errorKey(code);
  const text = key === "flexy.error.generic" && message ? message : String(t(key as never));
  return (
    <div role="alert" className="flex gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />
      <div className="space-y-2">
        <p className="font-medium text-destructive">{text}</p>
        {code === "insufficient_balance" && (
          <p className="text-muted-foreground">
            {user?.posRole === "owner" ? (
              <Link href="/flexy/wallet" className="font-semibold text-primary underline-offset-2 hover:underline">
                {t("flexy.error.topUpLink")}
              </Link>
            ) : (
              t("flexy.error.askOwner")
            )}
          </p>
        )}
      </div>
    </div>
  );
}

/** A value that must keep its left-to-right order inside RTL text: phones, serials, keys, amounts. */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={className}>
      {children}
    </bdi>
  );
}

/** Copy-to-clipboard button with a short "copied" state. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked: nothing to do */
        }
      }}
    >
      {done ? <Check className="me-1.5 h-4 w-4" aria-hidden /> : <Copy className="me-1.5 h-4 w-4" aria-hidden />}
      {label}
    </Button>
  );
}
