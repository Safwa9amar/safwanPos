"use client";

import { Loader2, RefreshCw, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";

import { createScanLink, pollScanLink } from "@/app/purchases/scan/actions";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { isScanError, type ScanActionError, type ScanLink } from "@/lib/blink/types/invoice-scan";
import { formatNumber } from "@/lib/money";
import { ScanErrorBanner } from "./scan-error";

const POLL_MS = 2000;

/** "Send from phone": shows a QR, counts down the link and waits for the phone's upload. */
export function PhoneQrPanel({ onReady }: { onReady: (scanId: string) => void }) {
  const { t, language } = useTranslation();
  const [link, setLink] = useState<ScanLink | null>(null);
  const [error, setError] = useState<ScanActionError | null>(null);
  const [state, setState] = useState<"waiting" | "failed" | "expired">("waiting");
  const [remaining, setRemaining] = useState(0);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  const create = useCallback(async () => {
    setLink(null);
    setError(null);
    setState("waiting");
    const res = await createScanLink();
    if (isScanError(res)) setError(res);
    else setLink(res.link);
  }, []);

  useEffect(() => {
    // Create the link once when the tab opens.
    void create();
  }, [create]);

  // Countdown to expiry.
  useEffect(() => {
    if (!link || state !== "waiting") return;
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(link.expires_at).getTime() - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) setState("expired");
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [link, state]);

  // Poll every 2 s until the phone has uploaded; stops on unmount / terminal state.
  useEffect(() => {
    if (!link || state !== "waiting") return;
    let stopped = false;
    let busy = false;
    const id = window.setInterval(async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const res = await pollScanLink(link.token);
        if (stopped) return;
        if (isScanError(res)) {
          if (res.code === "link_expired") setState("expired");
          return;
        }
        const { status, scan_id } = res.status;
        if (status === "ready" && scan_id) {
          stopped = true;
          onReadyRef.current(scan_id);
        } else if (status === "failed") {
          stopped = true;
          setState("failed");
        } else if (status === "expired") {
          stopped = true;
          setState("expired");
        }
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [link, state]);

  if (error) {
    return (
      <div className="space-y-3">
        <ScanErrorBanner code={error.code} message={error.error} />
        <Button variant="outline" onClick={create}>
          <RefreshCw className="me-2 h-4 w-4" />
          {t("invoice_scan.phone.new_link")}
        </Button>
      </div>
    );
  }
  if (!link) {
    return (
      <div className="flex h-56 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const mm = Math.floor(remaining / 60);
  const ss = remaining % 60;
  const clock = `${formatNumber(mm, language)}:${formatNumber(ss, language, { minimumIntegerDigits: 2 })}`;

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className={state === "waiting" ? "rounded-xl border bg-white p-3" : "rounded-xl border bg-white p-3 opacity-30"}>
        <QRCodeSVG value={link.url} size={180} level="M" />
      </div>
      {state === "waiting" && (
        <>
          <p className="flex items-center gap-2 text-sm font-medium">
            <Smartphone className="h-4 w-4" />
            {t("invoice_scan.phone.scan_with_phone")}
          </p>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t("invoice_scan.phone.waiting")}
            <span className="font-mono tabular-nums" dir="ltr">
              {clock}
            </span>
          </p>
        </>
      )}
      {state === "expired" && (
        <>
          <p className="text-sm text-muted-foreground">{t("invoice_scan.phone.expired")}</p>
          <Button variant="outline" onClick={create}>
            <RefreshCw className="me-2 h-4 w-4" />
            {t("invoice_scan.phone.new_link")}
          </Button>
        </>
      )}
      {state === "failed" && (
        <>
          <ScanErrorBanner code="ai_failed" />
          <Button variant="outline" onClick={create}>
            <RefreshCw className="me-2 h-4 w-4" />
            {t("invoice_scan.phone.new_link")}
          </Button>
        </>
      )}
    </div>
  );
}
