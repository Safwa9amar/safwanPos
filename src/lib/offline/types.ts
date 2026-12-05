/** Offline sync — shapes shared by the local DB, the engine and the `/sync-api` bridge (snake_case = wire). */

export type OpStatus = "pending" | "applied" | "review" | "rejected";

/** One queued operation. `seq` is this till's own order; the server applies in that order. */
export interface OutboxOp {
  opId: string;
  seq: number;
  kind: string;
  payload: unknown;
  /** ISO, the till's clock when it happened. */
  occurredAt: string;
  status: OpStatus;
  /** Times the server answered "retry" for it. */
  attempts: number;
  error: string | null;
  code: string | null;
  result: unknown;
  syncedAt: string | null;
}

export interface SyncDevice {
  id: string;
  code: number;
  name: string;
  retired: boolean;
}
export interface SyncLimits {
  warn_h: number;
  block_h: number;
}

export interface BeatBody {
  device_id: string;
  pending: number;
  oldest_pending_at: string | null;
  app_version?: string;
  closing?: boolean;
}
export interface BeatResponse {
  server_now: string;
  limits: SyncLimits;
  device: SyncDevice;
}

export interface WireOp {
  op_id: string;
  seq: number;
  kind: string;
  occurred_at: string;
  payload: unknown;
}
export interface PushBody {
  device_id: string;
  device_now: string;
  ops: WireOp[];
}
export interface WireResult {
  op_id: string;
  status: "applied" | "review" | "rejected" | "retry";
  duplicate: boolean;
  result?: unknown;
  error?: string;
  code?: string;
}
export interface PushResponse {
  server_now: string;
  results: WireResult[];
}

export interface PullResponse {
  server_now: string;
  cursor: string;
  tables: Record<string, { rows: Record<string, unknown>[]; deleted: string[] }>;
}

export interface LocalStaff {
  id: string;
  name: string;
  role: "manager" | "cashier" | "repair";
  is_active: boolean;
  updated_at: string;
}
export interface LocalSettings {
  id: string;
  name: string;
  logo: string | null;
  phone: string | null;
  pos_settings: Record<string, string>;
}
