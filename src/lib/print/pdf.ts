import { createPrintFrame } from "./frame";
import type { PrintRequest } from "./print";
import { resolvePaper } from "./paper";

/**
 * Where a page may be cut: the bottom edge of every row/block, in px relative to
 * the top of `root`. Cutting only there keeps a table row from being sliced in
 * half across two PDF pages.
 */
export function collectBreakpoints(root: HTMLElement): number[] {
  const top = root.getBoundingClientRect().top;
  return Array.from(root.querySelectorAll<HTMLElement>("tr, .pd-avoid, .pd-item, .pd-row, .pd-block"))
    .map((el) => el.getBoundingClientRect().bottom - top)
    .filter((y) => y > 0)
    .sort((a, b) => a - b);
}

/**
 * Splits `[start, end)` into pages of at most `pageHeight`, preferring to cut at
 * a breakpoint. Pure so it can be unit tested.
 */
export function slicePages(start: number, end: number, pageHeight: number, breakpoints: number[]): Array<[number, number]> {
  const pages: Array<[number, number]> = [];
  let cursor = start;
  while (cursor < end - 0.5) {
    const limit = cursor + pageHeight;
    if (limit >= end) {
      pages.push([cursor, end]);
      break;
    }
    // Largest breakpoint that fits, but not so early that the page is mostly blank.
    const fit = breakpoints.filter((y) => y <= limit && y > cursor + pageHeight * 0.3);
    const cut = fit.length ? fit[fit.length - 1] : limit;
    pages.push([cursor, cut]);
    cursor = cut;
  }
  return pages;
}

async function toDataUrl(src: string): Promise<string | null> {
  try {
    const res = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Cross-origin images would taint the canvas; re-inline them as data URLs first. */
async function inlineImages(doc: Document): Promise<void> {
  await Promise.all(
    Array.from(doc.images).map(async (img) => {
      if (!img.src || img.src.startsWith("data:")) return;
      const data = await toDataUrl(img.src);
      if (!data) {
        img.remove(); // an unreadable logo must not break the export
        return;
      }
      img.src = data;
      try {
        await img.decode();
      } catch {
        /* ignore */
      }
    })
  );
}

/**
 * Downloads the document as a PDF.
 *
 * The PDF is a raster of the very same HTML that gets printed, drawn by the
 * browser's own text engine. That is deliberate: jsPDF cannot shape Arabic (it
 * has no joining or bidi support, so letters come out disconnected and
 * reversed), and embedding a font does not change that. Rasterising trades
 * selectable text for output that is always identical to the printout, in any
 * language, with no extra font data shipped. The raster is made with
 * html-to-image (an SVG foreignObject, so the browser itself lays out and
 * shapes the text); html2canvas was tried first but re-implements text layout
 * and paints Cairo a few px off its line box. Roll paper gives one page as tall
 * as the receipt; A4/A5 are cut into pages only between rows.
 */
export async function downloadPdf(request: PrintRequest & { filename: string }): Promise<void> {
  const spec = resolvePaper(request.paper);
  const frame = await createPrintFrame({ ...request, copies: 1 });
  try {
    await inlineImages(frame.doc);
    const copy = frame.doc.querySelector<HTMLElement>(".pd-copy")!;
    const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);

    const scale = spec.kind === "sheet" ? 2.5 : 4;
    const rect = copy.getBoundingClientRect();
    const cssHeight = rect.height;
    const breakpoints = collectBreakpoints(copy);
    const canvas = await toCanvas(copy, {
      pixelRatio: scale,
      backgroundColor: "#ffffff",
      width: Math.ceil(rect.width),
      height: Math.ceil(cssHeight),
      // The iframe's own @font-face rules are embedded as data URLs.
      cacheBust: false,
    });

    const pxPerMm = canvas.width / spec.widthMm;

    if (spec.heightMm === null || spec.kind === "label") {
      const heightMm = spec.heightMm ?? canvas.height / pxPerMm;
      const pdf = new jsPDF({ unit: "mm", format: [spec.widthMm, heightMm], orientation: spec.widthMm > heightMm ? "landscape" : "portrait" });
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, spec.widthMm, canvas.height / pxPerMm);
      pdf.save(request.filename);
      return;
    }

    const pageHeightMm = spec.heightMm;
    const padTop = spec.paddingMm.top;
    const padBottom = spec.paddingMm.bottom;
    const usable = pageHeightMm - padTop - padBottom;
    const regionStart = padTop * pxPerMm;
    const regionEnd = canvas.height - padBottom * pxPerMm;
    const cssToCanvas = canvas.height / Math.ceil(cssHeight);
    const pages = slicePages(
      regionStart,
      regionEnd,
      usable * pxPerMm,
      breakpoints.map((y) => y * cssToCanvas)
    );

    const pdf = new jsPDF({ unit: "mm", format: [spec.widthMm, pageHeightMm], orientation: "portrait" });
    pages.forEach(([from, to], i) => {
      if (i > 0) pdf.addPage([spec.widthMm, pageHeightMm], "portrait");
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = Math.max(1, Math.round(to - from));
      const ctx = slice.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, from, canvas.width, to - from, 0, 0, canvas.width, to - from);
      pdf.addImage(slice.toDataURL("image/jpeg", 0.95), "JPEG", 0, padTop, spec.widthMm, (to - from) / pxPerMm);
    });
    pdf.save(request.filename);
  } finally {
    frame.dispose();
  }
}
