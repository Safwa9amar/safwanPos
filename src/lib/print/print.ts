import { createPrintFrame } from "./frame";
import type { PrintDocumentOptions } from "./html";

export type PrintRequest = Omit<PrintDocumentOptions, "fontCss" | "bodyClass" | "measuredHeightMm">;

/**
 * Prints an HTML document through the browser's print dialog.
 *
 * One pipeline for every printout: a hidden iframe with the right `lang`/`dir`,
 * the app's fonts, a print stylesheet and an `@page` rule sized to the chosen
 * paper with a zero margin (which is what stops Chrome adding its own header
 * and footer). Resolves once the dialog has been handed off.
 */
export async function printDocument(request: PrintRequest): Promise<void> {
  const frame = await createPrintFrame(request);
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      frame.win.removeEventListener("afterprint", finish);
      // Some browsers fire afterprint before the spooler has read the page.
      setTimeout(() => {
        frame.dispose();
        resolve();
      }, 500);
    };
    frame.win.addEventListener("afterprint", finish);
    // Safety net: browsers that never fire afterprint must not leak the frame.
    setTimeout(finish, 120_000);
    frame.win.focus();
    frame.win.print();
    // print() blocks while the dialog is open in Chromium; where it does not
    // (Safari/Firefox), afterprint or the timeout above cleans up.
    if (navigator.userAgent.includes("Chrome")) finish();
  });
}
