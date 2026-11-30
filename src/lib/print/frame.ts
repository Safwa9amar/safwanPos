import { collectFontCss, fontVariableClasses } from "./fonts";
import { buildPrintDocument, type PrintDocumentOptions } from "./html";
import { pageCss, pxToMm, resolvePaper } from "./paper";

export interface PrintFrame {
  iframe: HTMLIFrameElement;
  win: Window;
  doc: Document;
  /** Height of one copy, mm. */
  heightMm: number;
  dispose: () => void;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Resolves once every image has loaded (or failed — a broken logo must not block a sale). */
async function imagesReady(doc: Document, timeoutMs = 6000): Promise<void> {
  const pending = Array.from(doc.images).filter((img) => !img.complete);
  if (pending.length === 0) return;
  await Promise.race([
    Promise.all(
      pending.map(
        (img) =>
          new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          })
      )
    ),
    sleep(timeoutMs),
  ]);
}

/**
 * Renders the document into an off-screen iframe and waits until it is safe to
 * print or rasterise: layout done, web fonts loaded, images loaded.
 */
export async function createPrintFrame(opts: Omit<PrintDocumentOptions, "fontCss" | "bodyClass">): Promise<PrintFrame> {
  const spec = resolvePaper(opts.paper);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  // Laid out at the real paper width (so measurements are right) but invisible.
  iframe.style.cssText = `position:fixed;top:0;left:-10000px;width:${spec.widthMm}mm;height:${spec.heightMm ?? 400}mm;border:0;opacity:0;pointer-events:none;`;
  document.body.appendChild(iframe);

  const win = iframe.contentWindow!;
  const doc = win.document;
  doc.open();
  doc.write(
    buildPrintDocument({ ...opts, fontCss: collectFontCss(), bodyClass: fontVariableClasses() })
  );
  doc.close();

  await sleep(0);
  await imagesReady(doc);
  // Fonts only start loading once text that needs them is laid out.
  void doc.body.offsetHeight;
  await nextFrame();
  try {
    await Promise.race([doc.fonts.ready, sleep(5000)]);
  } catch {
    /* fonts API unavailable */
  }
  await nextFrame();

  const first = doc.querySelector<HTMLElement>(".pd-copy");
  const heightMm = first ? pxToMm(first.getBoundingClientRect().height) : 0;

  // Roll paper: the page is exactly as tall as one copy.
  if (spec.heightMm === null) {
    const style = doc.getElementById("pd-page");
    if (style) style.textContent = pageCss(opts.paper, heightMm);
  }

  return { iframe, win, doc, heightMm, dispose: () => iframe.remove() };
}
