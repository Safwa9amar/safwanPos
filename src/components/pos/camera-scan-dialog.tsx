"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Loader2, RotateCcw, VideoOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cameraProblem, loadDetector, type CameraProblem } from "@/lib/barcode-camera";
import { cn } from "@/lib/utils";

/** Pause between two reads of the video (ms): enough for a phone, light on the battery. */
const READ_EVERY = 150;
/** The same code is taken again only after this long (ms): hold a can in front of the camera, it is added once. */
const SAME_CODE_PAUSE = 1500;

type Status = "starting" | "live" | CameraProblem;

/**
 * A camera button and its scanner: a dialog that films with the back camera and hands every barcode it reads to
 * `onCode`. On the till it stays open for the next product ("Done" closes it); with `single` (a form field) it closes
 * on the first code.
 */
export function CameraScanButton({
  onCode,
  single = false,
  className,
}: {
  onCode: (code: string) => void;
  single?: boolean;
  className?: string;
}) {
  const { t } = useTranslation("translation");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={cn("h-10 w-10 shrink-0", className)}
        onClick={() => setOpen(true)}
        aria-label={t("pos.camera.open")}
        title={t("pos.camera.open")}
      >
        <Camera className="h-5 w-5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <CameraScanContent onCode={onCode} single={single} onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function CameraScanContent({ onCode, single, onDone }: { onCode: (code: string) => void; single: boolean; onDone: () => void }) {
  const { t } = useTranslation("translation");
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [attempt, setAttempt] = useState(0);
  const [last, setLast] = useState<{ code: string; id: number } | null>(null);
  // The latest handler: the page's scan handler changes on every render, the read loop must not restart for it.
  const onCodeRef = useRef(onCode);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onCodeRef.current = onCode;
    onDoneRef.current = onDone;
  }, [onCode, onDone]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = { code: "", at: 0 };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const video = videoRef.current;
        if (stopped || !video) return;
        video.srcObject = stream;
        await video.play();
        const detector = await loadDetector();
        if (stopped) return;
        setStatus("live");

        const read = async () => {
          if (stopped) return;
          if (video.readyState >= 2) {
            try {
              const found = await detector.detect(video);
              const code = found[0]?.rawValue?.trim();
              const now = Date.now();
              if (code && !stopped && (code !== seen.code || now - seen.at > SAME_CODE_PAUSE)) {
                onCodeRef.current(code);
                navigator.vibrate?.(60);
                if (single) {
                  stopped = true;
                  onDoneRef.current();
                  return;
                }
                setLast({ code, id: now });
              }
              if (code) {
                seen.code = code;
                seen.at = now;
              }
            } catch {
              // A frame that cannot be read: try the next one.
            }
          }
          timer = setTimeout(read, READ_EVERY);
        };
        void read();
      } catch (error) {
        if (!stopped) setStatus(cameraProblem(error));
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [attempt, single]);

  const problem = status !== "starting" && status !== "live";

  return (
    <DialogContent
      aria-describedby={undefined}
      className="gap-3 bg-zinc-950 p-3 text-white sm:max-w-md [&>button:last-child]:text-white"
      // Nothing to type here: keep the phone keyboard closed.
      onOpenAutoFocus={(e) => e.preventDefault()}
    >
      <DialogTitle className="pe-8 text-base">{t("pos.camera.title")}</DialogTitle>
      <div className="relative aspect-[3/4] max-h-[60dvh] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted autoPlay />
        {status === "live" && (
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="relative h-[30%] w-[80%] rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]">
              <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded-full bg-primary" />
            </div>
          </div>
        )}
        {status === "starting" && (
          <div className="absolute inset-0 grid place-items-center text-sm text-white/80">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("pos.camera.starting")}
            </span>
          </div>
        )}
        {problem && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <VideoOff className="h-8 w-8 text-white/70" />
            <p>{t(`pos.camera.${status}`)}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setStatus("starting");
                setAttempt((n) => n + 1);
              }}
            >
              <RotateCcw className="me-2 h-4 w-4" />
              {t("pos.camera.retry")}
            </Button>
          </div>
        )}
      </div>
      <p aria-live="polite" className="min-h-6 text-center text-sm text-white/80">
        {last ? (
          <span key={last.id} className="swap-in inline-flex items-center gap-1.5 font-medium text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {t("pos.camera.scanned", { code: last.code })}
          </span>
        ) : (
          status === "live" && t("pos.camera.hint")
        )}
      </p>
      <Button type="button" size="lg" className="w-full" onClick={onDone}>
        {t("pos.camera.done")}
      </Button>
    </DialogContent>
  );
}
