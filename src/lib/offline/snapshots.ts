import Dexie from "dexie";

import { actorKey, canSee, type Access, type Actor } from "@/lib/offline/roles";
import { PosLocalDb } from "@/lib/offline/db";
import { API_CALL_KIND, type SnapFx, type SnapPatch, type SnapshotRow } from "@/lib/offline/snapshot-types";

/**
 * Snapshots: the last answer of each read page (a server action / API call), kept in this till's database so the page
 * opens with no internet. See `docs/offline-page-recipe.md`.
 *
 * What is stored is the SERVER's value. Changes still waiting in the queue (`api.call` operations, see api-call.ts) are
 * kept as data patches next to the operation and applied when a snapshot is READ (`readSnapshotView`), so a fresh fetch
 * never loses them and a refused operation just stops being applied.
 */

/** A single snapshot bigger than this (JSON size) is not stored: the page still works online, it just is not available offline. */
export const SNAPSHOT_MAX_BYTES = 2 * 1024 * 1024;
/** All snapshots together: past this, the OLDEST (by `savedAt`) are removed until the new one fits. */
export const SNAPSHOT_TOTAL_MAX_BYTES = 40 * 1024 * 1024;
/** Item snapshots prefetched from a list are not fetched again while the stored one is younger than this. */
export const PREFETCH_TTL_MS = 10 * 60 * 1000;
/** Prefetch limits (see `prefetchItems`). */
export const PREFETCH_CONCURRENCY = 3;
export const PREFETCH_CAP = 40;

// ─── Keys ───

/**
 * Builds a snapshot key: `<area>.<thing>[.<id>]`.
 *   snapKey("repairs.item", id)              -> "repairs.item.<id>"
 *   snapKey("repairs.list")                  -> "repairs.list"
 *   snapKey("repairs.list", { status: "open" }) -> "repairs.list.status=open"   (params sorted, empty ones left out)
 * Prefixes work for invalidation: "repairs.list" matches every variant of the list.
 */
export function snapKey(base: string, arg?: string | number | Record<string, string | number | boolean | null | undefined>): string {
  if (arg === undefined || arg === null) return base;
  if (typeof arg === "string" || typeof arg === "number") return `${base}.${arg}`;
  const parts = Object.entries(arg)
    .filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `${base}.${parts.join("&")}` : base;
}

/** Does `pattern` (a key, or a prefix ending in `*`) name `key`? */
export const keyMatches = (pattern: string, key: string): boolean => (pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : pattern === key);

// ─── Patches (pure) ───

const segments = (at?: string): string[] => (at ? at.split(".").filter(Boolean) : []);

function containerAt(root: unknown, at?: string): { parent: Record<string, unknown> | null; name: string; value: unknown } {
  const path = segments(at);
  if (!path.length) return { parent: null, name: "", value: root };
  let cur = root as Record<string, unknown> | undefined;
  for (let i = 0; i < path.length - 1; i++) {
    const next = cur?.[path[i]];
    if (next === null || typeof next !== "object") return { parent: null, name: "", value: undefined };
    cur = next as Record<string, unknown>;
  }
  const name = path[path.length - 1];
  return { parent: cur ?? null, name, value: cur?.[name] };
}

/**
 * Applies patches that target `key` to `data` and returns the new value (`data` is not changed). A patch whose target
 * (array / object at `at`) is missing is skipped: it never invents structure.
 */
export function applyPatchesTo<T>(data: T, key: string, patches: SnapPatch[]): T {
  const mine = patches.filter((p) => keyMatches(p.key, key));
  if (!mine.length) return data;
  let root: unknown = structuredClone(data);
  for (const p of mine) {
    if (p.op === "set") {
      const { parent, name } = containerAt(root, p.at);
      if (!segments(p.at).length) root = structuredClone(p.value);
      else if (parent) parent[name] = structuredClone(p.value);
      continue;
    }
    const { value } = containerAt(root, p.at);
    if (p.op === "merge") {
      if (value && typeof value === "object" && !Array.isArray(value)) Object.assign(value as object, structuredClone(p.fields));
      continue;
    }
    if (p.op === "inc") {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const o = value as Record<string, unknown>;
        const next = (typeof o[p.field] === "number" ? (o[p.field] as number) : 0) + p.by;
        o[p.field] = p.min === undefined ? next : Math.max(p.min, next);
      }
      continue;
    }
    if (!Array.isArray(value)) continue;
    if (p.op === "updateAll") {
      for (const r of value) {
        if (r && typeof r === "object" && Object.entries(p.where ?? {}).every(([k, v]) => (r as Record<string, unknown>)[k] === v)) Object.assign(r as object, structuredClone(p.fields));
      }
      continue;
    }
    const idField = ("idField" in p && p.idField) || "id";
    if (p.op === "appendIn" || p.op === "removeIn" || p.op === "incIn") {
      const row = value.find((r) => r && typeof r === "object" && (r as Record<string, unknown>)[idField] === p.id) as Record<string, unknown> | undefined;
      if (!row) continue;
      if (p.op === "incIn") {
        const next = (typeof row[p.field] === "number" ? (row[p.field] as number) : 0) + p.by;
        row[p.field] = p.min === undefined ? next : Math.max(p.min, next);
        continue;
      }
      const inner = row[p.field];
      if (!Array.isArray(inner)) continue;
      const itemId = p.itemIdField ?? "id";
      if (p.op === "appendIn") {
        if (p.row[itemId] !== undefined && inner.some((r) => r && (r as Record<string, unknown>)[itemId] === p.row[itemId])) continue;
        inner.push(structuredClone(p.row));
      } else {
        for (let i = inner.length - 1; i >= 0; i--) if (inner[i] && (inner[i] as Record<string, unknown>)[itemId] === p.itemId) inner.splice(i, 1);
      }
      continue;
    }
    if (p.op === "append" || p.op === "prepend") {
      if (value.some((r) => r && (r as Record<string, unknown>)[idField] === p.row[idField] && p.row[idField] !== undefined)) continue;
      if (p.op === "append") value.push(structuredClone(p.row));
      else value.unshift(structuredClone(p.row));
    } else if (p.op === "update") {
      for (const r of value) if (r && (r as Record<string, unknown>)[idField] === p.id) Object.assign(r as object, structuredClone(p.fields));
    } else if (p.op === "remove") {
      for (let i = value.length - 1; i >= 0; i--) if (value[i] && (value[i] as Record<string, unknown>)[idField] === p.id) value.splice(i, 1);
    }
  }
  return root as T;
}

/** Replaces every occurrence of a temporary id (inside strings too: paths, keys) with the real one, deeply. */
export function replaceIds<T>(value: T, map: Record<string, string>): T {
  const entries = Object.entries(map);
  if (!entries.length) return value;
  const swap = (s: string) => entries.reduce((acc, [from, to]) => (acc.includes(from) ? acc.split(from).join(to) : acc), s);
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return swap(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [swap(k), walk(x)]));
    return v;
  };
  return walk(value) as T;
}

// ─── Storage ───

const sizeOf = (json: string): number => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(json).length : json.length);

/** Meta key: the role the snapshots were last scrubbed for. `putSnapshot` refuses rows that role may not see (a fetch started before a role change cannot write an owner-only row after the scrub). */
export const SNAP_ROLE_KEY = "snapRole";

/**
 * `superseded` = a change invalidated this key while the fetch was running, so the answer may predate it: the stored row (with that change baked in) is kept and stays stale.
 * `forbidden` = the acting role may not see this data (a role change happened while the fetch ran).
 */
export type PutResult = { stored: true; evicted: number } | { stored: false; reason: "too_big" | "unserializable" | "superseded" | "forbidden" };

/**
 * Stores the server's answer for a key (replacing the previous one). Skips anything above SNAPSHOT_MAX_BYTES, and removes
 * the oldest other snapshots while the total would pass SNAPSHOT_TOTAL_MAX_BYTES. `startedAt` = when the fetch began: an
 * invalidation that happened after it keeps the snapshot stale (the answer may predate the change).
 */
export async function putSnapshot(
  db: PosLocalDb,
  key: string,
  data: unknown,
  opts: { minRole: Access; now?: () => Date; startedAt?: Date; maxBytes?: number; totalMaxBytes?: number }
): Promise<PutResult> {
  let json: string;
  try {
    json = JSON.stringify(data);
    if (json === undefined) return { stored: false, reason: "unserializable" };
  } catch {
    return { stored: false, reason: "unserializable" };
  }
  const bytes = sizeOf(json);
  if (bytes > (opts.maxBytes ?? SNAPSHOT_MAX_BYTES)) return { stored: false, reason: "too_big" };
  const savedAt = (opts.now?.() ?? new Date()).toISOString();
  const totalMax = opts.totalMaxBytes ?? SNAPSHOT_TOTAL_MAX_BYTES;
  return db.transaction("rw", [db.snapshots, db.meta], async () => {
    const scrubbedFor = scrubbedActor((await db.meta.get(SNAP_ROLE_KEY))?.value);
    if (scrubbedFor && !canSee(scrubbedFor, opts.minRole)) return { stored: false as const, reason: "forbidden" as const };
    const existing = await db.snapshots.get(key);
    // An invalidation (a change the server accepted) happened after this fetch began: the answer may be from before it. Keep the row that has the change baked in.
    if (existing?.staleAt && opts.startedAt && existing.staleAt > opts.startedAt.toISOString()) return { stored: false as const, reason: "superseded" as const };
    let evicted = 0;
    // Sizes come from the `bytes` index (no row is loaded to add them up).
    const sizes = (await db.snapshots.orderBy("bytes").keys()) as number[];
    let total = sizes.reduce((a, b) => a + b, 0) - (existing?.bytes ?? 0) + bytes;
    if (total > totalMax) {
      for (const k of (await db.snapshots.orderBy("savedAt").primaryKeys()) as string[]) {
        if (total <= totalMax) break;
        if (k === key) continue;
        const row = await db.snapshots.get(k);
        await db.snapshots.delete(k);
        total -= row?.bytes ?? 0;
        evicted++;
      }
    }
    await db.snapshots.put({ key, data, savedAt, minRole: opts.minRole, bytes, staleAt: null });
    return { stored: true as const, evicted };
  });
}

/** The raw stored row (the server's value, no waiting changes applied). */
export const getSnapshotRow = (db: PosLocalDb, key: string): Promise<SnapshotRow | undefined> => db.snapshots.get(key);

/** The patches of the operations still waiting, oldest first. */
export async function pendingPatches(db: PosLocalDb): Promise<SnapPatch[]> {
  const ops = await db.outbox
    .where("kind")
    .equals(API_CALL_KIND)
    .filter((o) => o.status === "pending")
    .sortBy("seq");
  const out: SnapPatch[] = [];
  for (const op of ops) {
    const fx = (await db.meta.get(`fx:${op.opId}`))?.value as { snap?: SnapFx } | undefined;
    if (fx?.snap) out.push(...fx.snap.patches);
  }
  return out;
}

export interface SnapshotView<T = unknown> {
  data: T;
  savedAt: string;
  /** An operation changed this since it was fetched: refetch when online. */
  stale: boolean;
  /** When it was marked stale (changes each time: lets a page refetch again if it was marked while a fetch was running). */
  staleAt: string | null;
  /** Changes still waiting to be sent are shown on top of the stored value. */
  hasPending: boolean;
}

/**
 * What a page shows for a key: the stored value with the waiting changes on top. null = nothing stored, or the acting
 * `role` may not see it (the row is deleted at the next scrub; it is never served).
 */
export async function readSnapshotView<T = unknown>(db: PosLocalDb, key: string, role: Actor): Promise<SnapshotView<T> | null> {
  const row = await db.snapshots.get(key);
  if (!row || !canSee(role, row.minRole)) return null;
  const patches = (await pendingPatches(db)).filter((p) => keyMatches(p.key, key));
  return { data: patches.length ? applyPatchesTo(row.data as T, key, patches) : (row.data as T), savedAt: row.savedAt, stale: !!row.staleAt, staleAt: row.staleAt ?? null, hasPending: patches.length > 0 };
}

/** Marks every snapshot whose key starts with one of the prefixes (a trailing `*` is ignored) as stale. Returns how many. */
export async function invalidateSnapshots(db: PosLocalDb, prefixes: string[], now: () => Date = () => new Date()): Promise<number> {
  if (!prefixes.length) return 0;
  const at = now().toISOString();
  const wanted = prefixes.map((p) => p.replace(/\*$/, ""));
  return db.transaction("rw", db.snapshots, async () => {
    const keys = ((await db.snapshots.toCollection().primaryKeys()) as string[]).filter((k) => wanted.some((p) => k.startsWith(p)));
    for (const k of keys) await db.snapshots.update(k, { staleAt: at });
    return keys.length;
  });
}

/** Writes patches into the stored rows (a change the server accepted, shown at once until the refetch). `map` swaps temp ids for real ones. */
export async function bakePatches(db: PosLocalDb, patches: SnapPatch[], map: Record<string, string> = {}): Promise<void> {
  const real = replaceIds(patches, map);
  if (!real.length) return;
  await db.transaction("rw", db.snapshots, async () => {
    // Keys only (no row is read unless a patch targets it): a 50-call reconnect must not read the whole table fifty times.
    for (const key of (await db.snapshots.toCollection().primaryKeys()) as string[]) {
      if (!real.some((p) => keyMatches(p.key, key))) continue;
      const row = await db.snapshots.get(key);
      if (row) await db.snapshots.put({ ...row, data: applyPatchesTo(row.data, row.key, real) });
    }
  });
}

/** After an operation that made records with temporary ids was applied: the real ids replace them in snapshots (data and keys). */
export async function replaceTempIds(db: PosLocalDb, map: Record<string, string>): Promise<void> {
  const temps = Object.keys(map);
  if (!temps.length) return;
  await db.transaction("rw", db.snapshots, async () => {
    for (const row of await db.snapshots.toArray()) {
      const json = JSON.stringify(row.data);
      if (!temps.some((t) => row.key.includes(t) || json.includes(t))) continue;
      const next = replaceIds(row, map);
      if (next.key !== row.key) await db.snapshots.delete(row.key);
      await db.snapshots.put(next);
    }
  });
}

// ─── Role scrub, sign-out ───

/** What the last scrub stored: `{ mark, role, permissions }` (older builds stored the bare role string). */
const markOf = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof v === "object" ? ((v as { mark?: string }).mark ?? null) : null);
const scrubbedActor = (v: unknown): Actor => {
  if (typeof v === "string") return v;
  if (!v || typeof v !== "object") return null;
  const o = v as { role?: string | null; permissions?: Record<string, boolean> | null };
  return o.role ? { posRole: o.role, staff: { permissions: o.permissions ?? null } } : null;
};

/**
 * The acting role changed: delete every snapshot it may not see (an owner-only figure must not sit readable on a till a
 * cashier is using). Also drops the optimistic patches kept for refused operations (they hold the same data). Returns how many
 * snapshots were deleted. Called from the same place as `clearCosts` (sync-context, when `user.posRole` changes).
 */
export async function scrubSnapshots(db: PosLocalDb, role: Actor): Promise<number> {
  const mark = actorKey(role);
  const perms = typeof role === "object" && role ? role.staff?.permissions ?? null : null;
  return db.transaction("rw", [db.snapshots, db.outbox, db.meta], async () => {
    // Same role as the last scrub: every row written since passed `putSnapshot`'s role check, so there is nothing to find. (Skips reading the whole table at every app start.)
    if (mark && markOf((await db.meta.get(SNAP_ROLE_KEY))?.value) === mark) return 0;
    await db.meta.put({ key: SNAP_ROLE_KEY, value: !mark ? null : perms ? { mark, role: typeof role === "string" ? role : role?.posRole ?? null, permissions: perms } : typeof role === "string" ? role : role?.posRole ?? null });
    const drop = (await db.snapshots.toArray()).filter((r) => !canSee(role, r.minRole)).map((r) => r.key);
    if (drop.length) await db.snapshots.bulkDelete(drop);
    for (const op of await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status !== "pending").toArray()) {
      const fx = (await db.meta.get(`fx:${op.opId}`))?.value as { snap?: SnapFx } | undefined;
      if (fx?.snap && !canSee(role, fx.snap.minRole ?? "owner")) await db.meta.put({ key: `fx:${op.opId}`, value: { ...fx, snap: { ...fx.snap, patches: [] } } });
    }
    return drop.length;
  });
}

/** Empties the optimistic patches saved next to waiting / refused `api.call` operations (they carry page data; the calls themselves are untouched). */
export async function blankAllPatches(db: PosLocalDb): Promise<void> {
  await db.transaction("rw", [db.outbox, db.meta], async () => {
    for (const op of await db.outbox.where("kind").equals(API_CALL_KIND).toArray()) {
      const fx = (await db.meta.get(`fx:${op.opId}`))?.value as { snap?: SnapFx } | undefined;
      if (fx?.snap?.patches?.length) await db.meta.put({ key: `fx:${op.opId}`, value: { ...fx, snap: { ...fx.snap, patches: [] } } });
    }
  });
}

/** Removes every snapshot of this store's database. */
export const clearSnapshots = (db: PosLocalDb): Promise<void> => db.snapshots.clear();

/**
 * Sign-out / store switch: remove the snapshots of EVERY store database on this browser (the till keeps one database per
 * store, and a sign-out does not know which ones were used). Called by `clearLocalSession`. Never throws.
 */
export async function wipeAllSnapshots(): Promise<void> {
  try {
    if (typeof indexedDB === "undefined") return;
    for (const name of await Dexie.getDatabaseNames()) {
      if (!name.startsWith("blink-pos:")) continue;
      const db = new PosLocalDb(name.slice("blink-pos:".length));
      try {
        await db.open();
        await db.snapshots.clear();
        await db.meta.delete(SNAP_ROLE_KEY);
        // The patches kept for waiting operations hold the same data: nothing to show for a store nobody is signed into.
        await blankAllPatches(db);
      } catch {
        // A database another tab holds open or that cannot be opened: leave it, the next role scrub / sign-out retries.
      } finally {
        db.close();
      }
    }
  } catch {
    // IndexedDB blocked: nothing stored, nothing to wipe.
  }
}

// ─── Prefetch for item pages ───

export interface PrefetchEntry {
  key: string;
  /** The item's detail, when the list already carries it (stored as is, no request). */
  data?: unknown;
  /** Otherwise fetch it (a server action). Runs in the background, `concurrency` at a time. */
  load?: () => Promise<unknown>;
}

/**
 * Stores the detail snapshot of list items so an item page opens offline even if it was never opened. Entries with `data`
 * are free; entries with `load` cost one request each, limited to `cap` entries (the first ones: pass the newest first)
 * and `concurrency` at a time, skipping items stored less than PREFETCH_TTL_MS ago. Never throws; returns how many were stored.
 *
 * Trade-off: `data` from the list is instant and exact only if the list rows carry everything the detail page shows;
 * `load` is complete but costs requests and bandwidth after every list fetch, and details older than the TTL are refreshed
 * lazily (when the item is opened online). Use `data` when the list is rich enough, `load` for the newest N items otherwise.
 */
export async function prefetchItems(
  db: PosLocalDb,
  entries: PrefetchEntry[],
  opts: { minRole: Access; concurrency?: number; cap?: number; now?: () => Date; shouldContinue?: () => boolean }
): Promise<number> {
  const now = opts.now ?? (() => new Date());
  let stored = 0;
  const fresh = async (key: string) => {
    const row = await db.snapshots.get(key);
    return !!row && !row.staleAt && now().getTime() - Date.parse(row.savedAt) < PREFETCH_TTL_MS;
  };
  const free = entries.filter((e) => e.data !== undefined);
  for (const e of free) {
    if (opts.shouldContinue && !opts.shouldContinue()) return stored;
    try {
      if ((await putSnapshot(db, e.key, e.data, { minRole: opts.minRole, now })).stored) stored++;
    } catch {
      // the database closed: stop quietly
      return stored;
    }
  }
  const costly = entries.filter((e) => e.data === undefined && e.load).slice(0, opts.cap ?? PREFETCH_CAP);
  let next = 0;
  const worker = async () => {
    while (next < costly.length) {
      if (opts.shouldContinue && !opts.shouldContinue()) return;
      const e = costly[next++];
      try {
        if (await fresh(e.key)) continue;
        const startedAt = now();
        const data = await e.load!();
        if ((await putSnapshot(db, e.key, data, { minRole: opts.minRole, now, startedAt })).stored) stored++;
      } catch {
        // One item failing (offline, forbidden) must not stop the others.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? PREFETCH_CONCURRENCY, costly.length || 1)) }, worker));
  return stored;
}

/** Network-class failures: the page falls back to its stored snapshot instead of showing an error. */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (e && typeof e === "object") {
    const o = e as { name?: string; message?: string; code?: string; network?: boolean };
    if (o.network === true || o.code === "network") return true;
    if (o.name === "AbortError" || o.name === "TimeoutError") return true;
    if (e instanceof TypeError || o.name === "TypeError") return /fetch|network|load failed|connection|internet/i.test(o.message ?? "");
    if (/failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|err_internet|offline|econnrefused|econnreset|enotfound|etimedout|socket hang up|could not reach/i.test(o.message ?? "")) return true;
  }
  return false;
}

/** Thrown by `ensureOk` when a server action answered `{ error }`. `network` = the Blink API (not the user's input) was unreachable. */
export class SnapshotFetchError extends Error {
  constructor(message: string, readonly code?: string, readonly network = code === "network") {
    super(message);
    this.name = "SnapshotFetchError";
  }
}

/** Turns a server action's `{ error }` answer into a thrown error (for `useSnapshot` fetchers), and narrows the type to the success shape. */
export function ensureOk<R extends object>(res: R): Exclude<R, { error: string }> {
  if ("error" in res && typeof (res as { error?: unknown }).error === "string") {
    throw new SnapshotFetchError((res as { error: string }).error, (res as { code?: string }).code);
  }
  return res as Exclude<R, { error: string }>;
}
