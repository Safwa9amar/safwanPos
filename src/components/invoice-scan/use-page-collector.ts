"use client";

import { useCallback, useState } from "react";

import { MAX_PAGES, acceptedFiles, loadPageCanvases, thumbnail } from "@/lib/invoice-scan/pages";

export interface CollectedPage {
  id: number;
  canvas: HTMLCanvasElement;
  thumb: string;
}

export type CollectError = "unreadable_image" | "unreadable_pdf" | "unsupported" | "too_many";

let seq = 0;

/** Holds the pages (<= 5) a merchant has picked, decoded in the browser. */
export function usePageCollector() {
  const [pages, setPages] = useState<CollectedPage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CollectError | null>(null);

  const add = useCallback(
    async (files: File[]) => {
      setError(null);
      const usable = acceptedFiles(files);
      if (usable.length === 0) {
        if (files.length > 0) setError("unsupported");
        return;
      }
      setBusy(true);
      try {
        const { canvases, truncated } = await loadPageCanvases(usable, MAX_PAGES - pages.length);
        setPages((prev) => [
          ...prev,
          ...canvases.map((canvas) => ({ id: ++seq, canvas, thumb: thumbnail(canvas) })),
        ].slice(0, MAX_PAGES));
        if (truncated) setError("too_many");
      } catch (e) {
        setError(e instanceof Error && e.message === "unreadable_pdf" ? "unreadable_pdf" : "unreadable_image");
      } finally {
        setBusy(false);
      }
    },
    [pages.length]
  );

  const remove = useCallback((id: number) => setPages((p) => p.filter((x) => x.id !== id)), []);
  const reset = useCallback(() => {
    setPages([]);
    setError(null);
  }, []);

  return { pages, busy, error, add, remove, reset, full: pages.length >= MAX_PAGES };
}
