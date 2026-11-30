import { PAPER_IDS, type PaperId } from "./paper";

/**
 * Printer preferences. A till printer is a property of the device, not of the
 * shop, so these live in localStorage rather than in the server's pos_settings.
 */
export interface PrintSettings {
  paper: PaperId;
  /** Print the receipt automatically when a sale completes. */
  autoPrint: boolean;
  /** Copies per job (1–3), printed as consecutive pages of one job. */
  copies: 1 | 2 | 3;
  showLogo: boolean;
  /** Show the closing "thank you" line. */
  showFooter: boolean;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paper: "80mm",
  autoPrint: false,
  copies: 1,
  showLogo: true,
  showFooter: true,
};

export const PRINT_SETTINGS_KEY = "blink-pos:print-settings";
export const PRINT_SETTINGS_EVENT = "blink-pos:print-settings-changed";

const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** Tolerant parser: anything missing or malformed falls back to its default. */
export function parsePrintSettings(raw: unknown): PrintSettings {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_PRINT_SETTINGS };
    }
  }
  if (!value || typeof value !== "object") return { ...DEFAULT_PRINT_SETTINGS };
  const v = value as Record<string, unknown>;
  const copies = Math.round(Number(v.copies));
  return {
    paper: (PAPER_IDS as readonly unknown[]).includes(v.paper) ? (v.paper as PaperId) : DEFAULT_PRINT_SETTINGS.paper,
    autoPrint: bool(v.autoPrint, DEFAULT_PRINT_SETTINGS.autoPrint),
    copies: (copies >= 1 && copies <= 3 ? copies : 1) as PrintSettings["copies"],
    showLogo: bool(v.showLogo, DEFAULT_PRINT_SETTINGS.showLogo),
    showFooter: bool(v.showFooter, DEFAULT_PRINT_SETTINGS.showFooter),
  };
}

export function loadPrintSettings(): PrintSettings {
  try {
    return parsePrintSettings(window.localStorage.getItem(PRINT_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_PRINT_SETTINGS };
  }
}

export function savePrintSettings(settings: PrintSettings): void {
  try {
    window.localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private mode / quota: the settings simply do not persist.
  }
  try {
    window.dispatchEvent(new Event(PRINT_SETTINGS_EVENT));
  } catch {
    /* non-browser */
  }
}
