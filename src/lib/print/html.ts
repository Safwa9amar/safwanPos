import { contentWidthMm, pageCss, resolvePaper, type PaperInput } from "./paper";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapes text for HTML. Everything user-controlled goes through this. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/**
 * Isolates a value that must keep its own left-to-right order inside an RTL
 * line: receipt numbers, dates, phone numbers, "#8B4C8A7E".
 */
export function ltr(value: unknown): string {
  return `<bdi dir="ltr">${esc(value)}</bdi>`;
}

/** Isolates a value with its own (auto-detected) direction: names, amounts, "1 x 200,00 دج". */
export function isolate(value: unknown): string {
  return `<bdi>${esc(value)}</bdi>`;
}

/**
 * "30/11/2026 13:35": numeric, 24 h, Latin digits in every language. Locale
 * formats put Arabic words ("م", month names) inside the date, which scrambles
 * as soon as it sits in an isolate.
 */
export function formatDateTime(value: Date | string, withTime = true): string {
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  return withTime ? `${date} ${p(d.getHours())}:${p(d.getMinutes())}` : date;
}

/** Text direction of a UI language. */
export const dirOf = (lang: string): "rtl" | "ltr" => (lang.split("-")[0] === "ar" ? "rtl" : "ltr");

/**
 * Repeats the content N times, each starting a fresh page, so N copies come out
 * of ONE print job (one dialog, one spool entry).
 */
export function repeatCopies(inner: string, copies: number): string {
  const n = Math.min(3, Math.max(1, Math.round(copies) || 1));
  return Array.from({ length: n }, () => `<div class="pd-copy">${inner}</div>`).join("");
}

const FONT_STACK_AR = `var(--font-cairo), "Cairo", "Geeza Pro", "Segoe UI", Tahoma, Arial, sans-serif`;
const FONT_STACK_LATIN = `var(--font-inter), "Inter", var(--font-cairo), "Helvetica Neue", Arial, sans-serif`;

/** Stylesheet shared by every printed document. */
export function baseCss(paper: PaperInput, dir: "rtl" | "ltr"): string {
  const p = resolvePaper(paper);
  const { top, inline, bottom } = p.paddingMm;
  const font = dir === "rtl" ? FONT_STACK_AR : FONT_STACK_LATIN;
  const label = p.kind === "label";
  return `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000;height:auto}
body{font-family:${font};font-size:${p.fontPx}px;line-height:1.35;text-align:start;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;letter-spacing:0}
.pd-copy{width:${p.widthMm}mm;${label ? `height:${p.heightMm}mm;overflow:hidden;` : ""}padding:${top}mm ${inline}mm ${bottom}mm;
  break-after:page;page-break-after:always;
  box-decoration-break:clone;-webkit-box-decoration-break:clone}
.pd-copy:last-child{break-after:auto;page-break-after:auto}
.pd-content{width:${contentWidthMm(p)}mm}
img{max-width:100%}
.pd-logo{display:block;margin:0 auto 1.5mm;max-height:${p.kind === "thermal" ? 16 : 22}mm;max-width:60%;object-fit:contain;
  filter:grayscale(1) contrast(1.15)}
.pd-center{text-align:center}
.pd-bold{font-weight:700}
.pd-small{font-size:.86em}
.pd-stamp{text-align:center;font-weight:700;font-size:1.15em;border:.5mm solid #000;padding:1mm 2mm;margin:1.5mm 0;break-inside:avoid;page-break-inside:avoid}
.pd-title{font-size:1.25em;font-weight:700;line-height:1.2}
.pd-row{display:flex;justify-content:space-between;align-items:baseline;gap:2mm;break-inside:avoid;page-break-inside:avoid}
.pd-row>:first-child{min-width:0;overflow-wrap:anywhere}
.pd-row>:last-child{text-align:end;white-space:nowrap}
.pd-row.pd-total{font-size:1.2em;font-weight:700;margin-top:.6mm}
.pd-sep{border:0;border-top:1px dashed #000;margin:1.8mm 0;height:0}
.pd-sep.pd-solid{border-top-style:solid}
.pd-item{break-inside:avoid;page-break-inside:avoid;margin:1.2mm 0}
.pd-item-name{font-weight:600;overflow-wrap:anywhere}
.pd-wrap{white-space:pre-wrap;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
tfoot{display:table-footer-group}
tr,.pd-avoid{break-inside:avoid;page-break-inside:avoid}
th,td{text-align:start;vertical-align:top;padding:1.6mm 1.5mm}
th{font-weight:700;border-bottom:.5mm solid #000}
td{border-bottom:.2mm solid #999}
.pd-num{text-align:end;white-space:nowrap;font-variant-numeric:tabular-nums}
.pd-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;padding-bottom:4mm;border-bottom:.5mm solid #000}
.pd-head .pd-logo{margin:0 0 2mm;max-width:45mm;max-height:20mm}
.pd-doc-title{font-size:1.9em;font-weight:700;line-height:1.1}
.pd-end{text-align:end}
.pd-block{margin:4mm 0}
.pd-totals{margin-top:4mm;margin-inline-start:auto;width:${p.kind === "sheet" && p.widthMm < 200 ? 62 : 80}mm}
.pd-totals .pd-row{padding:.8mm 0}
.pd-foot{margin-top:8mm;padding-top:3mm;border-top:.2mm solid #000;font-size:.9em;text-align:center}
`;
}

export interface PrintDocumentOptions {
  /** Inner markup of ONE copy. */
  body: string;
  paper: PaperInput;
  lang: string;
  title: string;
  copies?: number;
  /** `@font-face` + font-variable rules copied from the app (see `collectFontCss`). */
  fontCss?: string;
  /** Class names that define the font CSS variables (copied from the app's <body>). */
  bodyClass?: string;
  extraCss?: string;
  /** Measured height of one copy; only used for roll paper. */
  measuredHeightMm?: number;
}

/** A complete, self-contained HTML document ready for a print iframe. */
export function buildPrintDocument(o: PrintDocumentOptions): string {
  const dir = dirOf(o.lang);
  return `<!doctype html>
<html lang="${esc(o.lang)}" dir="${dir}">
<head>
<meta charset="utf-8">
<title>${esc(o.title)}</title>
<style id="pd-fonts">${o.fontCss ?? ""}</style>
<style id="pd-page">${pageCss(o.paper, o.measuredHeightMm)}</style>
<style id="pd-base">${baseCss(o.paper, dir)}${o.extraCss ?? ""}</style>
</head>
<body class="${esc(o.bodyClass ?? "")}">${repeatCopies(o.body, o.copies ?? 1)}</body>
</html>`;
}
