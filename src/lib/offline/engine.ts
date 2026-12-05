import type { Table } from "dexie";

import { getDeviceId, getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { applyResults, oldestPendingAt, pendingCount, pendingOps, pruneApplied } from "@/lib/offline/outbox";
import { TransportError, type SyncTransport, type TransportErrorKind } from "@/lib/offline/transport";
import type { PullResponse, SyncLimits } from "@/lib/offline/types";

export interface SyncState {
  /** Decided by reaching Blink, never by `navigator.onLine` (true on a Wi-Fi without internet). */
  connectivity: "unknown" | "online" | "offline";
  phase: "idle" | "pushing" | "pulling";
  /** Progress of the current push: `done` of `total`. */
  done: number;
  total: number;
  pending: number;
  lastSyncAt: string | null;
  problem: Exclude<TransportErrorKind, "offline"> | null;
  device: { code: number; name: string } | null;
}

export const INITIAL_SYNC_STATE: SyncState = {
  connectivity: "unknown",
  phase: "idle",
  done: 0,
  total: 0,
  pending: 0,
  lastSyncAt: null,
  problem: null,
  device: null,
};

const PUSH_BATCH = 50;

/** Local tables a pull may write. A table the server sends that is not listed here is ignored (older app, newer server). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pullTables = (db: PosLocalDb): Record<string, Table<any, string>> => ({ staff: db.staff, settings: db.settings });

export class SyncEngine {
  private state: SyncState = INITIAL_SYNC_STATE;
  private listeners = new Set<(s: SyncState) => void>();
  private running: Promise<SyncState> | null = null;

  constructor(
    private readonly db: PosLocalDb,
    private readonly transport: SyncTransport,
    private readonly opts: { now?: () => Date; appVersion?: string } = {}
  ) {}

  getState(): SyncState {
    return this.state;
  }

  subscribe(fn: (s: SyncState) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  private now(): Date {
    return this.opts.now?.() ?? new Date();
  }

  /** Re-read the queue size (call after `enqueue` so the pill updates at once). */
  async refreshPending(): Promise<void> {
    this.set({ pending: await pendingCount(this.db) });
  }

  /** One full round: heartbeat, push the queue, pull changes. Never throws; the result is the state. */
  syncOnce(): Promise<SyncState> {
    if (!this.running) {
      this.running = this.round().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async round(): Promise<SyncState> {
    try {
      const deviceId = await getDeviceId(this.db);
      const pending = await pendingCount(this.db);
      this.set({ pending, done: 0, total: pending, lastSyncAt: (await getMeta<string>(this.db, "lastSyncAt")) ?? null });

      const beat = await this.transport.beat({
        device_id: deviceId,
        pending,
        oldest_pending_at: await oldestPendingAt(this.db),
        app_version: this.opts.appVersion,
      });
      await setMeta(this.db, "lastContactAt", this.now().toISOString());
      await setMeta(this.db, "limits", beat.limits satisfies SyncLimits);
      await setMeta(this.db, "device", beat.device);
      this.set({ connectivity: "online", problem: null, device: { code: beat.device.code, name: beat.device.name } });

      let done = 0;
      for (;;) {
        const ops = await pendingOps(this.db, PUSH_BATCH);
        if (!ops.length) break;
        this.set({ phase: "pushing" });
        const res = await this.transport.push({
          device_id: deviceId,
          device_now: this.now().toISOString(),
          ops: ops.map((o) => ({ op_id: o.opId, seq: o.seq, kind: o.kind, occurred_at: o.occurredAt, payload: o.payload })),
        });
        const settled = await applyResults(this.db, res.results, () => this.now());
        done += settled;
        this.set({ done, pending: await pendingCount(this.db) });
        // Anything answered "retry" must wait for the next round, and so must everything after it.
        if (settled < ops.length) break;
      }

      this.set({ phase: "pulling" });
      const cursor = (await getMeta<string>(this.db, "cursor")) ?? null;
      await this.applyPull(await this.transport.pull(cursor));

      const lastSyncAt = this.now().toISOString();
      await setMeta(this.db, "lastSyncAt", lastSyncAt);
      await pruneApplied(this.db);
      this.set({ phase: "idle", lastSyncAt, pending: await pendingCount(this.db) });
    } catch (e) {
      const pending = await pendingCount(this.db).catch(() => this.state.pending);
      if (e instanceof TransportError && e.kind === "offline") {
        this.set({ phase: "idle", connectivity: "offline", pending });
      } else if (e instanceof TransportError) {
        this.set({ phase: "idle", connectivity: "online", problem: e.kind as SyncState["problem"], pending });
      } else {
        console.error("[sync]", e);
        this.set({ phase: "idle", problem: "server", pending });
      }
    }
    return this.state;
  }

  private async applyPull(res: PullResponse): Promise<void> {
    const tables = pullTables(this.db);
    await this.db.transaction("rw", this.db.tables, async () => {
      for (const [name, change] of Object.entries(res.tables)) {
        const table = tables[name];
        if (!table) continue;
        if (change.rows.length) await table.bulkPut(change.rows);
        if (change.deleted.length) await table.bulkDelete(change.deleted);
      }
      await setMeta(this.db, "cursor", res.cursor);
    });
  }
}

const BACKOFF_MS = [2_000, 5_000, 15_000, 60_000, 300_000];

/** How long to wait before the next round. `failures` = rounds in a row that could not reach Blink. */
export function nextDelay(state: Pick<SyncState, "connectivity" | "pending" | "problem">, failures: number): number {
  if (state.connectivity === "offline" || state.problem) {
    return BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1];
  }
  return state.pending > 0 ? 30_000 : 120_000;
}

/**
 * Keeps a till syncing while the app is open. Returns `stop`.
 * Only one tab per store syncs at a time (Web Locks), so two POS windows never send the same queue.
 */
export function startSyncLoop(engine: SyncEngine, lockName: string): { stop(): void; kick(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let failures = 0;

  const run = async () => {
    if (stopped) return;
    clearTimeout(timer);
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const state = locks
      ? await locks.request(lockName, { ifAvailable: true }, async (lock) => (lock ? engine.syncOnce() : engine.getState()))
      : await engine.syncOnce();
    failures = state.connectivity === "offline" || state.problem ? failures + 1 : 0;
    if (!stopped) timer = setTimeout(run, nextDelay(state, failures));
  };

  const kick = () => {
    failures = 0;
    void run();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") kick();
  };
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", onVisible);
  void run();

  return {
    kick,
    stop() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}
