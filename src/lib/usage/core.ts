// Pure core of the usage tracker: counts per (day, kind, key). No personal data ever: keys are fixed identifiers.
export type UsageKind = "page" | "feature";
export type UsageEvent = { kind: UsageKind; key: string; day: string; count: number };
/** day, kind, key -> count; the key of the map is `${day}|${kind}|${key}` (keys never contain "|"). */
export type UsageBuffer = Record<string, number>;

export const MAX_ENTRIES = 400;
export const MAX_KEY = 80;
export const MAX_AGE_DAYS = 7;
export const FLUSH_EVERY_MS = 5 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC = /^\d+$/;
/** A long opaque segment (a token, a hash, a base64 id): 16+ chars of letters/digits mixing at least one digit. */
const TOKEN = /^(?=.*\d)[A-Za-z0-9_-]{16,}$/;

/** The route pattern of a URL: no query / hash, uuid / numeric / token segments as `[id]`. Lower-cased, <= 80 chars. */
export function pagePattern(pathname: string): string {
  const clean = pathname.split("?")[0].split("#")[0];
  const segs = clean.split("/").filter(Boolean).map((s) => (UUID.test(s) || NUMERIC.test(s) || TOKEN.test(s) ? "[id]" : s.toLowerCase()));
  const out = "/" + segs.join("/");
  return out.slice(0, MAX_KEY);
}

/** Paths that are not product usage (sign-in flow, lock screen, the phone page of an invoice scan). */
export function isTrackablePage(pattern: string): boolean {
  return !/^\/(login|signup|lock|auth|scan|sync-api|api)(\/|$)/.test(pattern);
}

export const validKey = (key: string) => /^[a-z0-9/_\-.:[\]]{1,80}$/.test(key);

/** Local calendar day, YYYY-MM-DD. */
export function localDay(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const entryKey = (day: string, kind: UsageKind, key: string) => `${day}|${kind}|${key}`;

/** Drops the oldest days first until at most `max` distinct entries remain, and anything older than the server accepts. */
export function capBuffer(buf: UsageBuffer, now: Date = new Date(), max = MAX_ENTRIES): UsageBuffer {
  const oldest = localDay(new Date(now.getTime() - (MAX_AGE_DAYS + 1) * 86_400_000));
  const keys = Object.keys(buf).filter((k) => k.slice(0, 10) >= oldest);
  if (keys.length > max) keys.sort(); // day first -> oldest first
  const keep = keys.length > max ? keys.slice(keys.length - max) : keys;
  const out: UsageBuffer = {};
  for (const k of keep) out[k] = buf[k];
  return out;
}

/** A new buffer with +1 on (day, kind, key). Invalid keys are ignored. */
export function addCount(buf: UsageBuffer, kind: UsageKind, key: string, now: Date = new Date()): UsageBuffer {
  if (!validKey(key)) return buf;
  const k = entryKey(localDay(now), kind, key);
  return capBuffer({ ...buf, [k]: (buf[k] ?? 0) + 1 }, now);
}

/** Up to `max` events of the buffer (newest days first), as the API wants them. */
export function toEvents(buf: UsageBuffer, max = MAX_ENTRIES): UsageEvent[] {
  return Object.keys(buf)
    .sort()
    .reverse()
    .slice(0, max)
    .map((k) => {
      const [day, kind, ...rest] = k.split("|");
      return { day, kind: kind as UsageKind, key: rest.join("|"), count: Math.min(10_000, buf[k]) };
    });
}

/** The buffer minus what was sent (counts added meanwhile stay). */
export function subtractSent(buf: UsageBuffer, sent: UsageEvent[]): UsageBuffer {
  const out = { ...buf };
  for (const e of sent) {
    const k = entryKey(e.day, e.kind, e.key);
    const left = (out[k] ?? 0) - e.count;
    if (left > 0) out[k] = left;
    else delete out[k];
  }
  return out;
}

/** Reads a stored buffer defensively (anything malformed is dropped). */
export function parseBuffer(raw: string | null): UsageBuffer {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: UsageBuffer = {};
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
      if (typeof n === "number" && Number.isFinite(n) && n > 0 && /^\d{4}-\d{2}-\d{2}\|(page|feature)\|.+/.test(k)) out[k] = Math.floor(n);
    }
    return out;
  } catch {
    return {};
  }
}
