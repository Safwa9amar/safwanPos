"use client";

import { trackFeature } from "@/lib/usage";
import { Camera, FileUp, Loader2, ScanLine, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { createInvoiceScan } from "@/app/purchases/scan/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import { isScanError, type ScanActionError } from "@/lib/blink/types/invoice-scan";
import { MAX_PAGES, encodePages } from "@/lib/invoice-scan/pages";
import { cn } from "@/lib/utils";
import { PageStrip } from "./page-strip";
import { PhoneQrPanel } from "./phone-qr-panel";
import { ScanErrorBanner } from "./scan-error";
import { usePageCollector } from "./use-page-collector";

type Tab = "upload" | "camera" | "phone";

/** Where a finished scan is reviewed. `supplierId` pre-selects that supplier. */
export function reviewHref(scanId: string, supplierId?: string | null): string {
  const base = `/purchases/scan/${encodeURIComponent(scanId)}`;
  return supplierId ? `${base}?supplier=${encodeURIComponent(supplierId)}` : base;
}

const STAGES = ["uploading", "reading", "matching"] as const;

/**
 * Capture dialog: Upload (photo / PDF, drag and drop), Camera, or Phone (QR).
 * Reading takes ~5-15 s; the page that hosts this exports `maxDuration = 60`.
 */
export function InvoiceScanDialog({
  open,
  onOpenChange,
  supplierId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplierId?: string | null;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const collector = usePageCollector();
  const [tab, setTab] = useState<Tab>("upload");
  const [reading, setReading] = useState(false);
  const [stage, setStage] = useState(0);
  const [failure, setFailure] = useState<ScanActionError | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  // Fresh dialog each time it opens.
  useEffect(() => {
    if (open) return;
    collector.reset();
    setFailure(null);
    setReading(false);
    setStage(0);
    setTab("upload");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The server gives no progress events: walk the stage list on a timer.
  useEffect(() => {
    if (!reading) return;
    setStage(0);
    const a = window.setTimeout(() => setStage(1), 1500);
    const b = window.setTimeout(() => setStage(2), 7000);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [reading]);

  const goReview = (scanId: string) => {
    onOpenChange(false);
    router.push(reviewHref(scanId, supplierId));
  };

  const read = async () => {
    if (collector.pages.length === 0 || reading) return;
    setFailure(null);
    setReading(true);
    try {
      const pages = encodePages(collector.pages.map((p) => p.canvas));
      const res = await createInvoiceScan(pages, tab === "camera" ? "camera" : "upload");
      if (isScanError(res)) {
        setFailure(res);
        return;
      }
      trackFeature("purchase.scan_use");
      goReview(res.scan.id);
    } catch {
      setFailure({ error: "", code: "network" });
    } finally {
      setReading(false);
    }
  };

  const pick = (files: FileList | null, input?: HTMLInputElement | null) => {
    if (files && files.length > 0) void collector.add(Array.from(files));
    if (input) input.value = "";
  };

  const locked = reading;
  const hasPages = collector.pages.length > 0;

  return (
    <Dialog open={open} onOpenChange={(o) => (locked ? undefined : onOpenChange(o))}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5" />
            {t("invoice_scan.title")}
          </DialogTitle>
          <DialogDescription>{t("invoice_scan.capture.description")}</DialogDescription>
        </DialogHeader>

        {reading ? (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("invoice_scan.reading.title")}
            </p>
            <Progress value={((stage + 1) / (STAGES.length + 1)) * 100} className="h-1.5" />
            <ul className="space-y-1 text-sm">
              {STAGES.map((s, i) => (
                <li key={s} className={cn(i <= stage ? "text-foreground" : "text-muted-foreground")}>
                  {i < stage ? "✓ " : i === stage ? "… " : "· "}
                  {t(`invoice_scan.reading.${s}`)}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="upload">
                <FileUp className="me-1.5 h-4 w-4" />
                {t("invoice_scan.capture.tab_upload")}
              </TabsTrigger>
              <TabsTrigger value="camera">
                <Camera className="me-1.5 h-4 w-4" />
                {t("invoice_scan.capture.tab_camera")}
              </TabsTrigger>
              <TabsTrigger value="phone">
                <Smartphone className="me-1.5 h-4 w-4" />
                {t("invoice_scan.capture.tab_phone")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="upload" className="space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => pick(e.target.files, e.target)}
              />
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pick(e.dataTransfer.files);
                }}
                className={cn(
                  "cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-colors",
                  dragging ? "border-primary bg-primary/5" : "border-primary/40 hover:bg-muted/50"
                )}
              >
                <FileUp className="mx-auto mb-2 h-8 w-8 text-primary" />
                <p className="font-medium">{t("invoice_scan.capture.drop_title")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("invoice_scan.capture.drop_hint", { max: MAX_PAGES })}
                </p>
              </div>
            </TabsContent>

            <TabsContent value="camera" className="space-y-3">
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => pick(e.target.files, e.target)}
              />
              <div className="rounded-xl border-2 border-dashed border-primary/40 p-6 text-center">
                <Camera className="mx-auto mb-2 h-8 w-8 text-primary" />
                <p className="mb-3 text-sm text-muted-foreground">{t("invoice_scan.capture.camera_hint")}</p>
                <Button variant="outline" onClick={() => cameraRef.current?.click()} disabled={collector.full}>
                  <Camera className="me-2 h-4 w-4" />
                  {t("invoice_scan.capture.take_photo")}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="phone">
              {open && tab === "phone" && <PhoneQrPanel onReady={goReview} />}
            </TabsContent>

            {tab !== "phone" && (
              <div className="mt-3 space-y-3">
                <PageStrip
                  pages={collector.pages}
                  busy={collector.busy}
                  error={collector.error}
                  onRemove={collector.remove}
                />
                {failure && <ScanErrorBanner code={failure.code} message={failure.error} />}
                <Button className="w-full" onClick={read} disabled={!hasPages || collector.busy}>
                  <ScanLine className="me-2 h-4 w-4" />
                  {t("invoice_scan.capture.read", { pages: collector.pages.length })}
                </Button>
              </div>
            )}
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
