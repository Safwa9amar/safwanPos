import type { PaperId } from "./paper";

/** The sheet size an invoice prints on, remembered per device (a printer belongs to the till, not to the shop). */
export type InvoicePaper = Extract<PaperId, "A4" | "A5">;
export const INVOICE_PAPER_KEY = "blink-pos:invoice-paper";

export const parseInvoicePaper = (raw: unknown): InvoicePaper => (raw === "A5" ? "A5" : "A4");

export function loadInvoicePaper(): InvoicePaper {
  try {
    return parseInvoicePaper(window.localStorage.getItem(INVOICE_PAPER_KEY));
  } catch {
    return "A4";
  }
}

export function saveInvoicePaper(paper: InvoicePaper): void {
  try {
    window.localStorage.setItem(INVOICE_PAPER_KEY, paper);
  } catch {
    /* private mode: the choice just is not remembered */
  }
}
