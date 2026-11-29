/** Algerian mobile helpers (same rules as the Blink app: 05/06/07 + 8 digits). */

/** Any spelling → local 10-digit form "0697199774". */
export function dzPhoneToLocal(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.startsWith("00213")) return `0${digits.slice(5)}`;
  if (digits.startsWith("213")) return `0${digits.slice(3)}`;
  return digits;
}

/** → E.164 "+213697199774". */
export function dzPhoneToE164(input: string): string {
  return `+213${dzPhoneToLocal(input).replace(/^0/, "")}`;
}

export function isAlgerianMobile(input: string): boolean {
  return /^0[567]\d{8}$/.test(dzPhoneToLocal(input));
}
