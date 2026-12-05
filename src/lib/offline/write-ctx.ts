import type { PosLocalDb } from "@/lib/offline/db";

export type Translate = (key: string, opts?: Record<string, unknown>) => string;

/** What a write function needs to know about the till and the person at it. */
export interface WriteCtx {
  db: PosLocalDb;
  /** Who is unlocked on the till (null = the owner). Sent with every operation. */
  staffId: string | null;
  /** Shown as "recorded by". */
  userName: string;
  /** `user.posRole`: owner | manager | cashier | repair. */
  role: string | null;
  t: Translate;
  now?: () => Date;
}

export const clockOf = (ctx: WriteCtx): (() => Date) => ctx.now ?? (() => new Date());

/** The roles that may forgive debt, void a payment and use the finance screens (owner, manager, repair). */
export const isOwnerLike = (role: string | null) => role === "owner" || role === "manager" || role === "repair";
/** Deleting an expense is for the owner and managers only, as on the server. */
export const isOwnerOrManager = (role: string | null) => role === "owner" || role === "manager";

export const blank = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s === "" ? null : s;
};
