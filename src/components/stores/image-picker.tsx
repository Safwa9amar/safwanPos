"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";

import { useTranslation } from "@/hooks/use-translation";
import { compressImage } from "@/lib/compress-image";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const ACCEPT = "image/jpeg,image/png,image/webp";

/** Reads picked files into compressed JPEG data URLs (uploaded later, when the store is created). */
export function useImagePicker(maxSide: number, onError: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | File[] | null | undefined): Promise<string[]> => {
    const list = Array.from(files ?? []);
    if (list.length === 0) return [];
    setBusy(true);
    try {
      const out: string[] = [];
      for (const f of list) out.push(await compressImage(f, maxSide, 0.85));
      return out;
    } catch (e) {
      onError(e instanceof Error ? e.message : "");
      return [];
    } finally {
      setBusy(false);
    }
  };
  return { pick, busy };
}

/** A click-to-pick image tile (cover, logo, a document side) with a preview and a remove button. */
export function ImageTile({
  value,
  label,
  hint,
  onPick,
  onRemove,
  busy,
  className,
  round,
  uploadedLabel,
  replace = true,
}: {
  value: string | null;
  label: string;
  hint?: string;
  onPick: (files: FileList | null) => void;
  onRemove: () => void;
  busy?: boolean;
  className?: string;
  round?: boolean;
  uploadedLabel?: string;
  /** Clicking a filled tile picks a new file (off for list items: remove + add instead). */
  replace?: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className={cn("relative", className)}>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={busy || (!replace && !!value)}
        className={cn(
          "relative flex disabled:cursor-default h-full w-full flex-col items-center justify-center gap-1.5 overflow-hidden border-2 border-dashed border-primary/40 bg-accent/40 p-3 text-center text-sm font-semibold text-primary transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          round ? "rounded-full" : "rounded-2xl"
        )}
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={label} className="absolute inset-0 h-full w-full object-cover" />
        ) : busy ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <>
            <ImagePlus className="h-5 w-5" aria-hidden />
            <span>{label}</span>
            {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
          </>
        )}
        {value && uploadedLabel && (
          <span className="absolute bottom-2 start-2 rounded-full bg-success px-2 py-0.5 text-[11px] font-bold text-success-foreground">{uploadedLabel}</span>
        )}
      </button>
      {value && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={tx("stores.wizard.remove")}
          className="absolute end-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-foreground/70 text-background hover:bg-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
