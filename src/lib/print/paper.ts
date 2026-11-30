/**
 * Paper definitions and the `@page` CSS derived from them.
 *
 * Kept free of DOM access so it can be unit tested. Getting `@page` wrong is
 * silent — an invalid declaration is dropped and the browser falls back to
 * US Letter, which is what used to print receipts into the corner of a sheet.
 */

export const PAPER_IDS = ["80mm", "58mm", "A4", "A5"] as const;
export type PaperId = (typeof PAPER_IDS)[number];

export type PaperKind = "thermal" | "sheet" | "label";

export interface PaperSpec {
  kind: PaperKind;
  widthMm: number;
  /** Fixed height (sheets, labels). `null` = roll paper: measured from the content. */
  heightMm: number | null;
  /** Padding inside the page (the real `@page` margin stays 0 to hide browser headers). */
  paddingMm: { top: number; inline: number; bottom: number };
  /** Base type size in px. */
  fontPx: number;
}

export const PAPERS: Record<PaperId, PaperSpec> = {
  // 80 mm roll: ~72 mm printable.
  "80mm": { kind: "thermal", widthMm: 80, heightMm: null, paddingMm: { top: 3, inline: 4, bottom: 5 }, fontPx: 12 },
  // 58 mm roll: ~48 mm printable.
  "58mm": { kind: "thermal", widthMm: 58, heightMm: null, paddingMm: { top: 3, inline: 5, bottom: 5 }, fontPx: 11 },
  A4: { kind: "sheet", widthMm: 210, heightMm: 297, paddingMm: { top: 14, inline: 15, bottom: 14 }, fontPx: 13 },
  A5: { kind: "sheet", widthMm: 148, heightMm: 210, paddingMm: { top: 10, inline: 11, bottom: 10 }, fontPx: 11.5 },
};

/** Sticker used for barcode and repair labels. */
export const LABEL_50x30: PaperSpec = {
  kind: "label",
  widthMm: 50,
  heightMm: 30,
  paddingMm: { top: 1, inline: 1.5, bottom: 1 },
  fontPx: 9,
};

export type PaperInput = PaperId | PaperSpec;

export function resolvePaper(paper: PaperInput): PaperSpec {
  return typeof paper === "string" ? PAPERS[paper] ?? PAPERS["80mm"] : paper;
}

export function isThermal(paper: PaperInput): boolean {
  return resolvePaper(paper).kind === "thermal";
}

/** Printable width of the content box, in mm. */
export function contentWidthMm(paper: PaperInput): number {
  const p = resolvePaper(paper);
  return p.widthMm - p.paddingMm.inline * 2;
}

/** CSS px (96 per inch) to mm. */
export const pxToMm = (px: number): number => (px * 25.4) / 96;

/** Guards against sub-pixel rounding pushing the last line onto a blank page. */
export const ROLL_SLACK_MM = 2;

/**
 * The `@page` rule.
 *
 * The margin is always 0: Chrome prints its header/footer (title, URL, page
 * number, date) in the page margin, so a zero margin is what removes them. The
 * visual margin comes from padding on the sheet instead.
 *
 * Roll paper needs an explicit height — `size: 80mm auto` is invalid CSS. Pass
 * the measured content height; without one a tall placeholder is used and the
 * caller is expected to rewrite the rule after measuring.
 */
export function pageCss(paper: PaperInput, measuredHeightMm?: number): string {
  const p = resolvePaper(paper);
  const height = p.heightMm ?? (measuredHeightMm ? Math.ceil(measuredHeightMm) + ROLL_SLACK_MM : 400);
  return `@page { size: ${p.widthMm}mm ${height}mm; margin: 0; }`;
}

/** A4/A5 documents (statements, orders): a roll setting falls back to A4. */
export function sheetPaperFor(id: PaperId): PaperId {
  return PAPERS[id].kind === "sheet" ? id : "A4";
}

/** Roll-only documents (repair tickets): a sheet setting falls back to 80 mm. */
export function rollPaperFor(id: PaperId): PaperId {
  return PAPERS[id].kind === "thermal" ? id : "80mm";
}
