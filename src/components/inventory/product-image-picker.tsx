"use client";

import { Camera, ImagePlus, Link2, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import { useCallback, useRef, useState, useSyncExternalStore, type DragEvent } from "react";

import { importProductImageFromUrl, uploadProductImage } from "@/app/inventory/image-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import { compressImage } from "@/lib/compress-image";
import {
  checkImageUrl,
  checkPickedFile,
  imageErrorKey,
  outputTypeFor,
  PICKABLE_TYPES,
  type ProductImageErrorCode,
} from "@/lib/product-image";
import { OnlineOnly } from "@/components/offline/online-only";
import { useIsOffline } from "@/hooks/use-is-offline";
import { cn } from "@/lib/utils";

interface Props {
  /** Final image URL (Blink storage), or "" for none. */
  value: string;
  onChange: (url: string) => void;
  /** True while an upload / import is running (disable the form's submit meanwhile). */
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** Narrow column layout (add sheet): small tile with the buttons stacked under it. */
  compact?: boolean;
}

const COARSE = "(pointer: coarse)";
const coarseNow = () => window.matchMedia?.(COARSE).matches ?? false;
function subscribeCoarse(cb: () => void) {
  const mq = window.matchMedia?.(COARSE);
  mq?.addEventListener("change", cb);
  return () => mq?.removeEventListener("change", cb);
}

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * Product photo: upload (file / drag & drop / camera) or import from a URL.
 * Every path ends with a Blink storage URL passed to `onChange`.
 */
export function ProductImagePicker({ value, onChange, onBusyChange, disabled, className, compact }: Props) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<null | "upload" | "import">(null);
  const [error, setError] = useState<ProductImageErrorCode | null>(null);
  const [dragging, setDragging] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [url, setUrl] = useState("");
  const touch = useSyncExternalStore(subscribeCoarse, coarseNow, () => false);

  const run = useCallback(
    async (kind: "upload" | "import", job: () => Promise<{ ok: true; url: string } | { ok: false; code: ProductImageErrorCode }>) => {
      setError(null);
      setBusy(kind);
      onBusyChange?.(true);
      try {
        const res = await job();
        if (res.ok) {
          onChange(res.url);
          setUrl("");
          setUrlOpen(false);
        } else setError(res.code);
      } catch {
        setError("failed");
      } finally {
        setBusy(null);
        onBusyChange?.(false);
      }
    },
    [onChange, onBusyChange]
  );

  const handleFile = useCallback(
    (file: File | null | undefined) => {
      if (!file || busy || disabled) return;
      const bad = checkPickedFile(file);
      if (bad) return setError(bad);
      void run("upload", async () => {
        let dataUrl: string;
        try {
          dataUrl = await compressImage(file, 1600, 0.8, outputTypeFor(file.type));
        } catch {
          return { ok: false, code: "unreadable" } as const;
        }
        return uploadProductImage(dataUrl);
      });
    },
    [busy, disabled, run]
  );

  const submitUrl = () => {
    const bad = checkImageUrl(url);
    if (bad) return setError(bad);
    void run("import", () => importProductImageFromUrl(url));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const offline = useIsOffline();
  // Photo upload and URL import need internet; the current photo stays and can be removed.
  const locked = disabled || busy !== null || offline;
  const accept = PICKABLE_TYPES.join(",");

  return (
    <div className={cn("space-y-3", className)}>
      <div className={cn("flex items-start", compact ? "flex-col gap-2" : "flex-wrap gap-4")}>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!locked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed bg-accent/40 text-center transition-colors",
            compact ? "h-28 w-full" : "h-36 w-36",
            dragging ? "border-primary bg-accent" : "border-primary/40"
          )}
        >
          {value ? (
            // Plain <img>: the value can be any URL (e.g. discovery results), not only allow-listed hosts.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={tx("inventory.image.preview")} className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={locked}
              className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <ImagePlus className="h-6 w-6" aria-hidden />
              <span>{dragging ? tx("inventory.image.dropActive") : tx("inventory.image.drop")}</span>
            </button>
          )}
          {value && dragging && (
            <div className="absolute inset-0 flex items-center justify-center bg-primary/70 p-2 text-xs font-semibold text-primary-foreground">
              {tx("inventory.image.dropActive")}
            </div>
          )}
          {busy && (
            <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/80 text-xs font-medium">
              <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
              <span>{busy === "upload" ? tx("inventory.image.uploading") : tx("inventory.image.importing")}</span>
            </div>
          )}
        </div>

        <div className={cn("flex min-w-0 flex-col items-start gap-2", compact ? "w-full" : "flex-1")}>
          <div className="flex flex-wrap gap-2">
            <OnlineOnly inline>
            <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => fileRef.current?.click()}>
              {value ? <RefreshCw /> : <Upload />}
              {value ? tx("inventory.image.replace") : tx("inventory.image.upload")}
            </Button>
            {touch && (
              <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => cameraRef.current?.click()}>
                <Camera />
                {tx("inventory.image.camera")}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setUrlOpen((o) => !o)} aria-expanded={urlOpen}>
              <Link2 />
              {tx("inventory.image.fromUrl")}
            </Button>
            </OnlineOnly>
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  setError(null);
                  onChange("");
                }}
              >
                <Trash2 />
                {tx("inventory.image.remove")}
              </Button>
            )}
          </div>
          {!compact && <p className="text-xs text-muted-foreground">{tx("inventory.image.hint")}</p>}
        </div>
      </div>

      {urlOpen && (
        <div className="flex gap-2">
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitUrl();
              }
            }}
            inputMode="url"
            dir="ltr"
            aria-label={tx("inventory.image.urlLabel")}
            placeholder={tx("inventory.image.urlPlaceholder")}
            disabled={locked}
          />
          <Button type="button" onClick={submitUrl} disabled={locked || !url.trim()}>
            {busy === "import" ? <Loader2 className="animate-spin" /> : null}
            {tx("inventory.image.import")}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {tx(imageErrorKey(error))}
        </p>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
