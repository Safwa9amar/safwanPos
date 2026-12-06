import type { Access } from "@/lib/offline/roles";

/** One stored page answer. `data` is what the page's fetcher returned (the SERVER's value, without waiting local changes). */
export interface SnapshotRow {
  /** `<area>.<thing>[.<id>]`, see `snapKey`. */
  key: string;
  data: unknown;
  /** ISO time the server answered. */
  savedAt: string;
  /** Who may see it: a role group or an explicit role list. Rows above the acting role are deleted when it changes. */
  minRole: Access;
  /** Size of the JSON, for the size guard. */
  bytes: number;
  /** ISO: an operation changed something this snapshot shows; refetch it when online. A fetch that started before this does not clear it. */
  staleAt?: string | null;
}

/**
 * An optimistic change to a snapshot, as DATA (so it survives a reload while the operation waits, and is re-applied
 * on top of freshly fetched data). `key` is a snapshot key, or a prefix ending in `*` to hit every variant
 * (`repairs.list*` = `repairs.list` and `repairs.list.status=open`). `at` is a dot path to the array / object inside
 * `data` ("" = the root).
 */
export type SnapPatch = { key: string; at?: string } & (
  | { op: "set"; value: unknown }
  | { op: "merge"; fields: Record<string, unknown> }
  | { op: "append" | "prepend"; row: Record<string, unknown>; idField?: string }
  | { op: "update"; id: string; fields: Record<string, unknown>; idField?: string }
  | { op: "remove"; id: string; idField?: string }
  /** Every row of the array at `at` whose fields equal `where` (all rows when omitted) gets `fields`. */
  | { op: "updateAll"; where?: Record<string, unknown>; fields: Record<string, unknown> }
  /** Adds `by` to the number `field` of the object at `at` (never below `min` when given): counters like "unread". */
  | { op: "inc"; field: string; by: number; min?: number }
  /**
   * Row-level patches for ARRAYS NESTED IN A ROW (a repair ticket's `parts` / `payments` inside the list row). Unlike `update` with
   * an absolute array, each one is independent of the others, so cancelling or refusing ONE earlier call leaves the rest right.
   * `id` names the row of the array at `at`; `field` is the nested array (or number) on that row.
   */
  | { op: "appendIn"; id: string; idField?: string; field: string; row: Record<string, unknown>; itemIdField?: string }
  | { op: "removeIn"; id: string; idField?: string; field: string; itemId: string; itemIdField?: string }
  /** Adds `by` to the number `field` of the row with `id` (a balance, a count): the row-level `inc`. */
  | { op: "incIn"; id: string; idField?: string; field: string; by: number; min?: number }
);

/** What `queueApiCall` stores with a waiting operation (in `fx:<opId>`, next to the catalog effects). */
export interface SnapFx {
  patches: SnapPatch[];
  /** Key prefixes marked stale once the operation settles. */
  invalidates: string[];
  /** Temporary id made here -> field of the server's result that holds the real id. */
  tempIds?: Record<string, string>;
  /** Who may see the patched data (the patches are dropped from a retained rejected operation when the role cannot see it). */
  minRole?: Access;
  /**
   * Snapshot keys this call SEEDED itself (a temp record a create shows before it exists on the server, e.g. `repairs.item.tmp_…`).
   * They are deleted when the call is cancelled (`cancelWaitingApiCall`) or when it was refused and is dismissed. While it is
   * refused but not dismissed they stay, so the page can show the record as "refused" (see `refusedCallForKey`).
   */
  seeds?: string[];
}

/** The human sentence for the sync centre: plain text, or a translation key with values (resolved when shown, so it follows the language). */
export type ApiLabel = string | { key: string; params?: Record<string, string | number> };

export const API_CALL_KIND = "api.call";
export type ApiMethod = "POST" | "PUT" | "PATCH" | "DELETE";
export interface ApiCallPayload {
  method: ApiMethod;
  path: string;
  body?: unknown;
}
