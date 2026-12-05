import { sendBisecting } from "@/lib/offline/bisect-send";
import type { WireOp } from "@/lib/offline/types";

/** The rescue file: the operations still waiting on a till, as JSON, so an owner can hand them to Blink from any connected till. Pure; no I/O. */
export const RESCUE_FORMAT = "blink-pos-rescue";
export const RESCUE_VERSION = 1;
/** Larger files are refused before they are parsed. */
export const RESCUE_MAX_FILE_BYTES = 50_000_000;
/** One request carries at most this much (server limit: 500 operations / 4 MB). */
export const RESCUE_CHUNK_OPS = 200;
export const RESCUE_CHUNK_BYTES = 2_000_000;

export interface RescueFile {
  format: typeof RESCUE_FORMAT;
  version: 1;
  created_at: string;
  store_id: string;
  device_id: string;
  device_code: number | null;
  device_name: string | null;
  /** Blink's clock minus this PC's, measured at the till's last heartbeat. */
  clock_skew_ms: number | null;
  app_version: string | null;
  ops_count: number;
  ops: WireOp[];
}

export interface BuildRescueInput {
  deviceId: string;
  storeId: string;
  /** The operations still waiting, as they go on the wire. */
  ops: WireOp[];
  clockSkewMs: number | null;
  now: Date;
  deviceCode?: number | null;
  deviceName?: string | null;
  appVersion?: string | null;
}

export function buildRescueFile(i: BuildRescueInput): RescueFile {
  const ops = [...i.ops].sort((a, b) => a.seq - b.seq);
  return {
    format: RESCUE_FORMAT,
    version: RESCUE_VERSION,
    created_at: i.now.toISOString(),
    store_id: i.storeId,
    device_id: i.deviceId,
    device_code: i.deviceCode ?? null,
    device_name: i.deviceName ?? null,
    clock_skew_ms: typeof i.clockSkewMs === "number" && Number.isFinite(i.clockSkewMs) ? Math.round(i.clockSkewMs) : null,
    app_version: i.appVersion ?? null,
    ops_count: ops.length,
    ops,
  };
}

/** The longest clock difference the server accepts (30 days). */
const MAX_SKEW_MS = 30 * 86_400_000;

export interface RescueBody {
  format: typeof RESCUE_FORMAT;
  version: 1;
  file_id: string;
  store_id: string;
  device_id: string;
  uploader_device_id?: string;
  clock_skew_ms: number | null;
  ops: WireOp[];
}

/** One upload request for `POST /pos/sync/rescue`. `fileId` is one per upload run: every slice of the same upload carries the same one. */
export function buildRescueBody(file: Pick<RescueFile, "store_id" | "device_id" | "clock_skew_ms">, ops: WireOp[], o: { fileId: string; uploaderDeviceId?: string | null }): RescueBody {
  const skew = file.clock_skew_ms;
  return {
    format: RESCUE_FORMAT,
    version: RESCUE_VERSION,
    file_id: o.fileId,
    store_id: file.store_id,
    device_id: file.device_id,
    ...(o.uploaderDeviceId ? { uploader_device_id: o.uploaderDeviceId } : {}),
    clock_skew_ms: typeof skew === "number" && Number.isFinite(skew) && Math.abs(skew) <= MAX_SKEW_MS ? Math.round(skew) : null,
    ops,
  };
}

export function rescueFileName(f: Pick<RescueFile, "created_at" | "device_code">): string {
  const stamp = f.created_at.slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  return `blink-rescue-till${f.device_code ?? "x"}-${stamp}.json`;
}

export type RescueRefusal = "not_json" | "wrong_format" | "newer_version" | "wrong_store" | "empty" | "damaged" | "too_large";
export type RescueParse = { ok: true; file: RescueFile } | { ok: false; reason: RescueRefusal };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (reason: RescueRefusal): RescueParse => ({ ok: false, reason });

function tooLarge(text: string): boolean {
  if (text.length > RESCUE_MAX_FILE_BYTES) return true;
  if (text.length * 3 <= RESCUE_MAX_FILE_BYTES) return false;
  return new TextEncoder().encode(text).length > RESCUE_MAX_FILE_BYTES;
}

/** Validate a file's text. Pass `expectedStoreId` to refuse a file made for another store. */
export function parseRescueFile(text: string, expectedStoreId?: string): RescueParse {
  if (tooLarge(text)) return fail("too_large");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("not_json");
  }
  if (!isObj(raw) || raw.format !== RESCUE_FORMAT || typeof raw.version !== "number" || raw.version < 1) return fail("wrong_format");
  if (raw.version > RESCUE_VERSION) return fail("newer_version");
  if (typeof raw.store_id !== "string") return fail("damaged");
  if (expectedStoreId !== undefined && raw.store_id !== expectedStoreId) return fail("wrong_store");
  if (typeof raw.device_id !== "string" || !raw.device_id || !Array.isArray(raw.ops)) return fail("damaged");
  if (raw.ops.length === 0) return fail("empty");
  if (raw.ops_count !== raw.ops.length) return fail("damaged");
  const ids = new Set<string>();
  const seqs = new Set<number>();
  for (const o of raw.ops) {
    if (!isObj(o) || typeof o.op_id !== "string" || typeof o.seq !== "number" || !Number.isFinite(o.seq) || typeof o.kind !== "string" || typeof o.occurred_at !== "string") return fail("damaged");
    if (ids.has(o.op_id) || seqs.has(o.seq)) return fail("damaged");
    ids.add(o.op_id);
    seqs.add(o.seq);
  }
  const ops = (raw.ops as WireOp[]).map((o) => ({ ...o, staff_id: o.staff_id ?? null })).sort((a, b) => a.seq - b.seq);
  return { ok: true, file: { ...(raw as unknown as RescueFile), ops } };
}

/** Cut the operations into upload slices of at most `maxOps` operations / `maxBytes` of JSON, in seq order. A single oversized operation travels alone. */
export function chunkOps(ops: WireOp[], maxOps = RESCUE_CHUNK_OPS, maxBytes = RESCUE_CHUNK_BYTES): WireOp[][] {
  const chunks: WireOp[][] = [];
  let cur: WireOp[] = [];
  let bytes = 0;
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    const size = JSON.stringify(op).length;
    if (cur.length && (cur.length >= maxOps || bytes + size > maxBytes)) {
      chunks.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(op);
    bytes += size;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

export interface RescueSlice {
  results: { op_id: string; status: "applied" | "review" | "rejected" | "retry"; duplicate: boolean }[];
}
export interface RescueTotals {
  applied: number;
  duplicate: number;
  review: number;
  rejected: number;
  retry: number;
  /** Every slice was settled (nothing left to retry). */
  complete: boolean;
}

export function sumSlices(slice: RescueSlice): Omit<RescueTotals, "complete"> {
  const t = { applied: 0, duplicate: 0, review: 0, rejected: 0, retry: 0 };
  for (const r of slice.results) {
    if (r.status === "retry") t.retry++;
    else if (r.duplicate) t.duplicate++;
    else if (r.status === "applied") t.applied++;
    else if (r.status === "review") t.review++;
    else t.rejected++;
  }
  return t;
}

/** Sends the file slice by slice, in order; stops at the first slice with a `retry` (later records depend on earlier ones). */
export async function uploadRescue(
  file: Pick<RescueFile, "ops">,
  send: (ops: WireOp[]) => Promise<RescueSlice>,
  onProgress?: (done: number, total: number) => void,
  maxOps = RESCUE_CHUNK_OPS
): Promise<RescueTotals> {
  const totals: RescueTotals = { applied: 0, duplicate: 0, review: 0, rejected: 0, retry: 0, complete: true };
  const total = file.ops.length;
  let done = 0;
  for (const slice of chunkOps(file.ops, maxOps)) {
    // A slice the server rejects as unreadable (HTTP 400) is cut in halves until the offending operation is alone; that one is counted as rejected.
    const { results, poisoned } = await sendBisecting(slice, async (part) => (await send(part)).results, (e) => (e as { status?: number } | null)?.status === 400);
    const s = sumSlices({ results: results as RescueSlice["results"] });
    s.rejected += poisoned.length;
    totals.applied += s.applied;
    totals.duplicate += s.duplicate;
    totals.review += s.review;
    totals.rejected += s.rejected;
    totals.retry += s.retry;
    done += slice.length;
    onProgress?.(done, total);
    if (totals.retry > 0) {
      totals.complete = false;
      break;
    }
  }
  return totals;
}
