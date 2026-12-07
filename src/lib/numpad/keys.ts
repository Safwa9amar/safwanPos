// The on-screen number pad's typing rules. Pure, so they are unit-tested; the component only feeds them key taps.

export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "00" | "000" | "." | "back" | "clear";

export const PAD_MAX_LENGTH = 12;

export interface ApplyKeyOptions {
  /** First key since the field was focused: a digit replaces the whole value, like select-all. */
  fresh: boolean;
  /** Whether "." is allowed (whole-number fields ignore it). */
  decimals: boolean;
  maxLength?: number;
}

/** The text after one key tap. Never has leading zeros ("05"), more than one ".", or more than `maxLength` characters. */
export function applyKey(buffer: string, key: PadKey, opts: ApplyKeyOptions): string {
  const max = opts.maxLength ?? PAD_MAX_LENGTH;
  if (key === "clear") return "";
  if (key === "back") return buffer.slice(0, -1);

  const base = opts.fresh ? "" : buffer;
  if (key === ".") {
    if (!opts.decimals || base.includes(".")) return buffer;
    const next = base === "" ? "0." : `${base}.`;
    return next.length > max ? base : next;
  }

  let next = base + key;
  // No leading zeros: "0" then "5" is "5", "00" on an empty field is "0". "0.5" keeps its zero.
  if (!next.includes(".") && next.length > 1 && next.startsWith("0")) next = next.replace(/^0+/, "") || "0";
  return next.length > max ? base : next;
}
