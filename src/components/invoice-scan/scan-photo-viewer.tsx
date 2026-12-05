"use client";

import { ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import type { Box, InvoiceScan } from "@/lib/blink/types/invoice-scan";
import { formatNumber } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface ViewerRegion {
  /** `line:<key>` for a line, `header:<field>` for a header field. */
  id: string;
  box: Box;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/**
 * The invoice photos: zoom, page switch, and the read regions drawn on top.
 * Hovering a region reports its id; the region with `activeId` is highlighted.
 * Lines without a box simply have no region (nothing to highlight).
 */
export function ScanPhotoViewer({
  pages,
  regions,
  activeId,
  onHover,
}: {
  pages: InvoiceScan["pages"];
  regions: ViewerRegion[];
  activeId: string | null;
  onHover: (id: string | null) => void;
}) {
  const { t, language } = useTranslation();
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);

  // Hovering a line whose box sits on another page flips to that page.
  useEffect(() => {
    const r = regions.find((x) => x.id === activeId);
    if (r && r.box.page !== page && r.box.page < pages.length) setPage(r.box.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const current = pages[page];
  const here = regions.filter((r) => r.box.page === page);
  const clamp = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

  return (
    <div className="relative flex h-full min-h-[320px] flex-col overflow-hidden rounded-xl bg-muted/60">
      <div className="flex items-center justify-between gap-2 border-b bg-card/80 px-2 py-1.5">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            aria-label={t("invoice_scan.viewer.prev")}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </Button>
          <span className="min-w-14 text-center text-xs font-medium tabular-nums">
            {t("invoice_scan.viewer.page_of", {
              page: formatNumber(page + 1, language),
              total: formatNumber(pages.length, language),
            })}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setPage((p) => Math.min(pages.length - 1, p + 1))}
            disabled={page >= pages.length - 1}
            aria-label={t("invoice_scan.viewer.next")}
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setZoom((z) => clamp(z - 0.5))}
            disabled={zoom <= MIN_ZOOM}
            aria-label={t("invoice_scan.viewer.zoom_out")}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setZoom((z) => clamp(z + 0.5))}
            disabled={zoom >= MAX_ZOOM}
            aria-label={t("invoice_scan.viewer.zoom_in")}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setZoom(1)}
            disabled={zoom === 1}
            aria-label={t("invoice_scan.viewer.reset")}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-3" dir="ltr">
        {current && (
          <div className="relative mx-auto shadow-lg" style={{ width: `${zoom * 100}%` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.url}
              alt={t("invoice_scan.viewer.alt", { n: page + 1 })}
              className="block h-auto w-full select-none bg-white"
              draggable={false}
            />
            {here.map((r) => {
              const active = r.id === activeId;
              return (
                <div
                  key={r.id}
                  onMouseEnter={() => onHover(r.id)}
                  onMouseLeave={() => onHover(null)}
                  className={cn(
                    "absolute rounded-sm border transition-colors",
                    active
                      ? "z-10 border-2 border-primary bg-primary/20"
                      : "border-dashed border-primary/40 hover:border-primary hover:bg-primary/10"
                  )}
                  style={{
                    left: `${r.box.x * 100}%`,
                    top: `${r.box.y * 100}%`,
                    width: `${r.box.w * 100}%`,
                    height: `${r.box.h * 100}%`,
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
