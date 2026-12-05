"use client";

import { useCallback, useRef, useState } from "react";

import { lookupPurchaseBarcode } from "@/app/suppliers/purchase-order-actions";
import type { LibraryHit, PurchaseProduct } from "@/lib/blink/types/purchase-order";
import { playSound } from "@/lib/sounds";

export type PoNotice =
  | { tone: "ok" | "error"; text: string }
  | { tone: "library"; text: string; library: LibraryHit }
  | { tone: "unknown"; text: string; code: string };

/**
 * Handles a scan (keyboard-wedge Enter on 6-14 digits). Scans are processed one
 * at a time, in order, so a fast burst of codes never races on the order lines.
 * Outcomes: product -> added (+1 on rescan) with a beep; library -> notice with
 * the library card; none -> notice + quick-create sheet (owner/manager only).
 */
export function usePoScan({
  supplierId,
  canCreate,
  addProduct,
  t,
}: {
  supplierId: string;
  canCreate: boolean;
  /** Adds one unit; returns the quantity now in the order. */
  addProduct: (p: PurchaseProduct) => number;
  t: (key: string, o?: Record<string, unknown>) => string;
}) {
  const [notice, setNotice] = useState<PoNotice | null>(null);
  const [createCode, setCreateCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const clearTimer = useRef<number | null>(null);

  const show = useCallback((n: PoNotice | null) => {
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
    setNotice(n);
    if (n && (n.tone === "ok" || n.tone === "error")) {
      clearTimer.current = window.setTimeout(() => setNotice(null), 5000);
    }
  }, []);

  const run = useCallback(
    async (code: string) => {
      setBusy(true);
      try {
        const res = await lookupPurchaseBarcode(code, supplierId || undefined);
        if (res.error || !res.lookup) {
          playSound("error");
          show({ tone: "error", text: res.error ?? t("po.new.scan.lookup_failed") });
          return;
        }
        const l = res.lookup;
        if (l.kind === "product") {
          const qty = addProduct(l.product);
          playSound("scan");
          setCreateCode(null);
          show({ tone: "ok", text: t("po.new.scan.added", { code, name: l.product.name, count: qty }) });
        } else if (l.kind === "library") {
          playSound("warning");
          show({ tone: "library", text: t("po.new.scan.in_library"), library: l.library });
        } else {
          playSound("warning");
          show({ tone: "unknown", text: t("po.new.scan.unknown", { code }), code });
          if (canCreate) setCreateCode(code);
        }
      } finally {
        setBusy(false);
      }
    },
    [supplierId, addProduct, canCreate, show, t]
  );

  const scan = useCallback(
    (code: string) => {
      queue.current = queue.current.then(() => run(code)).catch(() => undefined);
    },
    [run]
  );

  return { scan, notice, setNotice: show, createCode, setCreateCode, busy };
}
