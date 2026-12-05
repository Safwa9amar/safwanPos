"use client";

import { Camera, CheckCircle2, Images, Loader2, Send, TimerOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { uploadPhonePages } from "@/app/scan/[token]/actions";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import { isScanError, type ScanActionError } from "@/lib/blink/types/invoice-scan";
import { MAX_PAGES, encodePages } from "@/lib/invoice-scan/pages";
import { cn } from "@/lib/utils";
import { PageStrip } from "./page-strip";
import { ScanErrorBanner } from "./scan-error";
import { usePageCollector } from "./use-page-collector";

const LANGS = [
  { code: "en", label: "EN" },
  { code: "fr", label: "FR" },
  { code: "ar", label: "عربي" },
] as const;

/** Mobile-first upload page for the "Send from phone" link. */
export function PhoneUpload({ token, storeName, valid }: { token: string; storeName: string | null; valid: boolean }) {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const collector = usePageCollector();
  const [state, setState] = useState<"idle" | "sending" | "done" | "expired">(valid ? "idle" : "expired");
  const [failure, setFailure] = useState<ScanActionError | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);

  // A phone has no saved preference: follow its language once.
  useEffect(() => {
    try {
      if (localStorage.getItem("language")) return;
      const nav = navigator.language.slice(0, 2);
      if (nav === "fr" || nav === "ar") setLanguage(nav);
    } catch {
      // storage blocked: keep the default
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (files: FileList | null, input: HTMLInputElement) => {
    if (files && files.length > 0) void collector.add(Array.from(files));
    input.value = "";
  };

  const send = async () => {
    if (collector.pages.length === 0 || state === "sending") return;
    setFailure(null);
    setState("sending");
    try {
      const res = await uploadPhonePages(token, encodePages(collector.pages.map((p) => p.canvas)));
      if (isScanError(res)) {
        if (res.code === "link_expired") setState("expired");
        else {
          setFailure(res);
          setState("idle");
        }
        return;
      }
      setState("done");
    } catch {
      setFailure({ error: "", code: "network" });
      setState("idle");
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-background px-4 py-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-muted-foreground">Blink POS</p>
          <h1 className="text-xl font-bold">{storeName || t("invoice_scan.phone_page.store_fallback")}</h1>
        </div>
        <div className="flex gap-1">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLanguage(l.code)}
              className={cn(
                "rounded-md border px-2 py-1 text-xs font-semibold",
                language === l.code ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
      </header>

      {state === "expired" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <TimerOff className="h-12 w-12 text-muted-foreground" />
          <h2 className="text-lg font-semibold">{t("invoice_scan.phone_page.expired_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("invoice_scan.phone_page.expired_body")}</p>
        </div>
      )}

      {state === "done" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <h2 className="text-lg font-semibold">{t("invoice_scan.phone_page.done_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("invoice_scan.phone_page.done_body")}</p>
        </div>
      )}

      {(state === "idle" || state === "sending") && (
        <>
          <div>
            <h2 className="text-lg font-semibold">{t("invoice_scan.phone_page.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("invoice_scan.phone_page.hint", { max: MAX_PAGES })}</p>
          </div>

          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => pick(e.target.files, e.target)}
          />
          <input
            ref={libraryRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => pick(e.target.files, e.target)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Button
              size="lg"
              className="h-20 flex-col gap-1"
              onClick={() => cameraRef.current?.click()}
              disabled={collector.full || state === "sending"}
            >
              <Camera className="h-6 w-6" />
              {t("invoice_scan.phone_page.take_photo")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="h-20 flex-col gap-1"
              onClick={() => libraryRef.current?.click()}
              disabled={collector.full || state === "sending"}
            >
              <Images className="h-6 w-6" />
              {t("invoice_scan.phone_page.choose_photos")}
            </Button>
          </div>

          <PageStrip
            pages={collector.pages}
            busy={collector.busy}
            error={collector.error}
            onRemove={collector.remove}
            disabled={state === "sending"}
          />
          {failure && <ScanErrorBanner code={failure.code} message={failure.error} />}

          <Button size="lg" className="mt-auto" onClick={send} disabled={collector.pages.length === 0 || state === "sending"}>
            {state === "sending" ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Send className="me-2 h-4 w-4" />}
            {state === "sending" ? t("invoice_scan.phone_page.sending") : t("invoice_scan.phone_page.send", { pages: collector.pages.length })}
          </Button>
        </>
      )}
    </main>
  );
}
