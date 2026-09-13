/**
 * Paper sizing for printed receipts.
 *
 * Shared by the point-of-sale receipt and the reprint in sales history so the
 * two cannot drift apart. It lives outside both components because getting it
 * wrong is silent: an invalid `@page` declaration is simply dropped and the
 * browser falls back to A4 or Letter, which is what made receipts print into
 * the corner of a full sheet.
 */

/** Width of the paper roll a point of sale prints on. */
export const RECEIPT_WIDTH_MM = 80;
export const PAGE_MARGIN_MM = 4;
/** A CSS reference pixel is 1/96in, so 1px = 25.4/96 mm. */
const MM_PER_PX = 25.4 / 96;
/** Guards against sub-pixel rounding clipping the last line. */
const PAGE_HEIGHT_SLACK_MM = 2;
/** Used only when the receipt cannot be measured. */
const FALLBACK_HEIGHT_MM = 200;
const PAGE_STYLE_ID = "receipt-page-size";

/**
 * Sizes the printed page to the rendered receipt.
 *
 * `@page` needs an explicit width AND height: `size: 80mm auto` reads correctly
 * but is invalid CSS, because a length cannot be combined with the `auto`
 * keyword. A fixed height is no good either — a one-line receipt would feed
 * 200mm of blank roll — so the height is measured from the element just before
 * printing. That works because the preview is laid out at the paper's real
 * width and type size.
 *
 * `scrollHeight` already includes the preview's own padding, which print drops
 * in favour of the page margin, so the two cancel and the margins must not be
 * added again here.
 */
export function applyReceiptPageSize(node: HTMLElement | null): void {
  const heightMm = node
    ? Math.ceil(node.scrollHeight * MM_PER_PX) + PAGE_HEIGHT_SLACK_MM
    : FALLBACK_HEIGHT_MM;

  let styleEl = document.getElementById(PAGE_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = PAGE_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent =
    `@page { size: ${RECEIPT_WIDTH_MM}mm ${heightMm}mm; margin: ${PAGE_MARGIN_MM}mm; }`;
}

/**
 * Removes the injected rule.
 *
 * Necessary because the barcode label sheet prints through the same mechanism
 * and needs different paper — leaving this in place would give it an 80mm roll.
 */
export function clearReceiptPageSize(): void {
  document.getElementById(PAGE_STYLE_ID)?.remove();
}
