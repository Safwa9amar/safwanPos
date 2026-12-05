import { scryptAsync } from "@noble/hashes/scrypt";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

/** Same shape the server enforces (blink-server src/validators/pos-auth.ts). */
const PIN_FORMAT = /^\d{4,6}$/;
/** Node's crypto.scrypt defaults, which blink-server's src/lib/pin.ts uses. Change them only together. */
const SCRYPT = { N: 16384, r: 8, p: 1, dkLen: 32 } as const;

export const PIN_TRIES = 5;
export const PIN_WAIT_MS = 5 * 60 * 1000;

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks a staff PIN against the verifier from the last sync. Used ONLY when the server cannot be
 * reached; online, the server checks the PIN and keeps its own attempt counter.
 */
export async function verifyPinOffline(pin: string, verifier: string | null | undefined): Promise<boolean> {
  if (!verifier || !PIN_FORMAT.test(pin)) return false;
  try {
    if (!verifier.startsWith("scrypt$")) {
      return sameHex(bytesToHex(sha256(utf8ToBytes(pin))), verifier.toLowerCase());
    }
    const [, saltHex, keyHex] = verifier.split("$");
    if (!saltHex || !keyHex) return false;
    const key = await scryptAsync(utf8ToBytes(pin), hexToBytes(saltHex), SCRYPT);
    return sameHex(bytesToHex(key), keyHex.toLowerCase());
  } catch {
    return false;
  }
}

/** Wrong-PIN counter of one staff member on this till. */
export interface PinTries {
  count: number;
  until: string | null;
}

export function afterWrongPin(state: PinTries, now: Date = new Date()): PinTries {
  const count = state.count + 1;
  return count >= PIN_TRIES ? { count: 0, until: new Date(now.getTime() + PIN_WAIT_MS).toISOString() } : { count, until: null };
}

export function lockedForSeconds(state: PinTries | undefined, now: Date = new Date()): number {
  if (!state?.until) return 0;
  return Math.max(0, Math.ceil((Date.parse(state.until) - now.getTime()) / 1000));
}
