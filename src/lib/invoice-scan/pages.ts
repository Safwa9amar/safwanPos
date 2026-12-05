/**
 * Browser-only: turns picked files (photos, PDFs) into the JPEG data URLs the
 * server takes — at most 5 pages, each <= 2000 px on the long side at q~0.85,
 * stepped down together when the whole upload would pass the ~4.5 MB request cap.
 */

export const MAX_PAGES = 5;
const MAX_SIDE = 2000;
/** Total base64 characters one upload may weigh (the host's request body limit is ~4.5 MB). */
export const MAX_TOTAL_CHARS = 4_200_000;
const LEVELS: { side: number; quality: number }[] = [
  { side: 2000, quality: 0.85 },
  { side: 1800, quality: 0.75 },
  { side: 1600, quality: 0.65 },
  { side: 1400, quality: 0.55 },
  { side: 1200, quality: 0.5 },
];

export function isPdf(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Drops anything that is neither an image nor a PDF. */
export function acceptedFiles(files: File[]): File[] {
  return files.filter((f) => f.type.startsWith("image/") || isPdf(f));
}

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function whiteBackground(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser cannot process images.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  return ctx;
}

async function imageToCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("unreadable_image"));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
    whiteBackground(c).drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pdfToCanvases(file: File, limit: number): Promise<HTMLCanvasElement[]> {
  // Loaded on demand: pdf.js touches browser globals on import and is large.
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const out: HTMLCanvasElement[] = [];
    const count = Math.min(doc.numPages, limit);
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = MAX_SIDE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const c = newCanvas(viewport.width, viewport.height);
      whiteBackground(c);
      await page.render({ canvas: c, viewport }).promise;
      out.push(c);
      page.cleanup();
    }
    return out;
  } finally {
    void doc.destroy();
  }
}

function encode(src: HTMLCanvasElement, side: number, quality: number): string {
  const scale = Math.min(1, side / Math.max(src.width, src.height));
  if (scale >= 1) return src.toDataURL("image/jpeg", quality);
  const c = newCanvas(src.width * scale, src.height * scale);
  whiteBackground(c).drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

/**
 * Files -> up to `room` page canvases (<= 2000 px), in order. PDFs give one canvas per
 * page. Throws `Error("unreadable_image")` / `Error("unreadable_pdf")` for a file that
 * cannot be decoded. `truncated` is true when pages were dropped past the cap.
 */
export async function loadPageCanvases(
  files: File[],
  room: number
): Promise<{ canvases: HTMLCanvasElement[]; truncated: boolean }> {
  const canvases: HTMLCanvasElement[] = [];
  let truncated = false;
  for (const file of acceptedFiles(files)) {
    const left = room - canvases.length;
    if (left <= 0) {
      truncated = true;
      break;
    }
    if (isPdf(file)) {
      try {
        canvases.push(...(await pdfToCanvases(file, left)));
      } catch {
        throw new Error("unreadable_pdf");
      }
    } else {
      canvases.push(await imageToCanvas(file));
    }
  }
  return { canvases, truncated };
}

/** JPEG data URLs for the pages, stepped down together until the upload fits the request cap. */
export function encodePages(canvases: HTMLCanvasElement[]): string[] {
  let pages: string[] = [];
  for (const level of LEVELS) {
    pages = canvases.map((c) => encode(c, level.side, level.quality));
    if (pages.reduce((n, p) => n + p.length, 0) <= MAX_TOTAL_CHARS) break;
  }
  return pages;
}

/** A small preview of a page canvas. */
export function thumbnail(c: HTMLCanvasElement, side = 160): string {
  return encode(c, side, 0.6);
}
