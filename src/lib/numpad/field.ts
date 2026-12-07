/** The few input facts the pad looks at (a real HTMLInputElement satisfies it). */
export interface PadFieldLike {
  tagName: string;
  type: string;
  disabled: boolean;
  readOnly: boolean;
  getAttribute(name: string): string | null;
}

/** An amount, price, quantity or count the pad can type: a number input or one that asks for a decimal / numeric keyboard. */
export function isNumericField(el: PadFieldLike | null | undefined): boolean {
  if (!el || el.tagName !== "INPUT") return false;
  if (el.disabled || el.readOnly) return false;
  if (el.type === "password" || el.getAttribute("data-numpad") === "off") return false;
  if (el.type === "number") return true;
  // While the pad is open it sets inputmode="none"; the original value is remembered in data-numpad-im.
  const mode = (el.getAttribute("data-numpad-im") ?? el.getAttribute("inputmode") ?? "").toLowerCase();
  return mode === "decimal" || mode === "numeric";
}

/** Whole-number fields have no "." key. */
export function allowsDecimals(el: PadFieldLike): boolean {
  const mode = (el.getAttribute("data-numpad-im") ?? el.getAttribute("inputmode") ?? "").toLowerCase();
  return mode !== "numeric";
}
